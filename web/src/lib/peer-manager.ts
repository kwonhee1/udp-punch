// 로비(접속 중인 기기 목록)와 상대별 연결을 관리한다.
// - 목록: Supabase Realtime presence
// - 연결 맺기: Supabase Realtime broadcast로 offer/answer를 주고받고(SupabaseRelay), 펀칭이 끝난 연결을 상대별로 보관한다.
// React에 의존하지 않는다. subscribe / getSnapshot으로 화면에 상태를 넘긴다.

import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { CONNECTION_TYPES, type ConnectionType, type ConnectionTypes, type Handshake } from "./connection";
import { ConnectionFactory } from "./connection-factory";
import type { DataPunchConnection } from "./data-punch-connection";
import type { VideoPunchConnection } from "./video-punch-connection";
import { formatBytes } from "./format";
import { deviceLabel, newId, randomName } from "./identity";
import { probePublicIp } from "./ice";
import { Message } from "./message";
import { MessageTransfer } from "./message-transfer";
import { describeReport, runNetworkTest } from "./network-test";
import { toRelayMessage, type RelayMessage, type Route } from "./relay";
import { SIGNAL_EVENT, SupabaseRelay } from "./supabase-relay";

const LOBBY_TOPIC = "lobby";
const MAX_LOGS = 1500;
/** 연결이 살아 있는지 확인하는 간격 */
const WATCH_INTERVAL_MS = 1000;
/**
 * 연결이 disconnected 등으로 바뀌어도 이 시간 안에 다시 connected가 되면 그대로 쓴다.
 * disconnected는 일시적일 수 있다(모바일 데이터 등). 이 시간이 지나거나 failed, closed가 되면 끊긴 것으로 본다.
 */
const DISCONNECT_GRACE_MS = 30_000;
/** 화면 공유를 멈췄다는 알림 (tcp로 보내는 Message.notice) */
const SCREEN_OFF = "screen:off";

/** 연결을 맺는 중인 시도 한 건. 같은 상대와 같은 종류에서는 하나만 진행한다. */
interface Attempt {
  route: Route;
  isCaller: boolean;
  /** 거는 쪽이 answer를 받았는지. 동시에 연결을 눌렀을 때 누구의 offer를 살릴지 정하는 데 쓴다. */
  answered: boolean;
}

export interface PeerInfo {
  id: string;
  name: string;
  device: string;
  ip: string | null;
}

/** 화면에 보여 줄 상대별 연결 상태 */
export type PeerState = "connecting" | "connected" | "failed" | "closed";

/** local: 같은 네트워크 방식(LocalConnection) / punch: 공인 주소 방식(UdpPunchConnection) */
export type ConnectionMode = "local" | "punch";

export interface PeerView {
  state: PeerState;
  /** 이 상대와 tcp 연결을 맺을 때 쓴 방식 */
  mode?: ConnectionMode;
  reason?: string;
  /** 연결이 일시적으로 끊겨 복구를 기다리는 중 */
  unstable?: boolean;
  /** 마지막 ping의 왕복 시간 (ms) */
  rtt?: number;
  /** 마지막 파일 보내기 결과 */
  fileNote?: { ok: boolean; text: string };
  /** 내가 이 상대에게 화면을 공유하는 중 */
  sharing?: boolean;
  /** 화면 공유 시작·중지 안내 */
  screenNote?: string;
  /** 상대가 공유 중인 화면 */
  remoteScreen?: MediaStream | null;
}

export interface ReceivedFile {
  id: string;
  from: string;
  fromName: string;
  name: string;
  mime: string;
  size: number;
  /** 다운로드용 blob: 주소 */
  url: string;
}

/** 주고받은 텍스트 한 건 */
export interface ChatMessage {
  id: string;
  /** 상대 id */
  peerId: string;
  peerName: string;
  /** 내가 보낸 것이면 true */
  mine: boolean;
  text: string;
}

export interface Snapshot {
  me: PeerInfo;
  lobby: string;
  ipProbed: boolean;
  /** 네트워크 시험이 진행 중인지 */
  networkTesting: boolean;
  peers: readonly PeerInfo[];
  views: Readonly<Record<string, PeerView>>;
  files: readonly ReceivedFile[];
  messages: readonly ChatMessage[];
  logs: readonly string[];
}

export interface PeerManagerConfig {
  supabaseUrl: string;
  supabaseKey: string;
}

export class PeerManager {
  private readonly config: PeerManagerConfig;
  private readonly me: PeerInfo;
  private readonly peers = new Map<string, PeerInfo>();
  /** 상대 id → 종류별 연결 */
  private readonly conns = new Map<string, Partial<ConnectionTypes>>();
  /** 상대 id → tcp 연결 위에서 큰 메시지를 나누고 합치는 객체 */
  private readonly transfers = new Map<string, MessageTransfer>();
  /** 연결을 맺는 중인 시도. 키는 `상대 id:종류` */
  private readonly attempts = new Map<string, Attempt>();
  /** 로비에 접속하면 하나 만들어 모든 연결이 함께 쓴다 */
  private relay: SupabaseRelay | null = null;
  private readonly opening = new Map<string, Promise<void>>();
  private readonly views = new Map<string, PeerView>();
  /** 내가 상대에게 보내는 중인 화면 */
  private readonly shares = new Map<string, MediaStream>();
  /** 연결이 connected가 아니게 된 시각 (복구를 기다리는 중인 연결). 키는 `상대 id:종류` */
  private readonly unstableSince = new Map<string, number>();
  private networkTesting = false;
  private readonly listeners = new Set<() => void>();
  private files: ReceivedFile[] = [];
  private messages: ChatMessage[] = [];
  private logs: string[] = [];
  private lobby = "접속 중…";
  private ipProbed = false;
  private db: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private subscribed = false;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private gen = 0; // start/stop마다 증가. 이전 start의 늦은 콜백을 무시하는 데 쓴다.
  private snapshot: Snapshot;

  constructor(config: PeerManagerConfig) {
    this.config = config;
    this.me = { id: newId(), name: randomName(), device: deviceLabel(), ip: null };
    this.snapshot = this.buildSnapshot();
  }

  // ===== 화면에 상태 넘기기 =====

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): Snapshot => this.snapshot;

  // ===== 시작과 끝 =====

  start(): void {
    if (this.db) return;
    const gen = ++this.gen;
    const alive = (): boolean => gen === this.gen;

    if (!this.config.supabaseUrl || !this.config.supabaseKey) {
      this.lobby = "설정 없음 (.env 확인)";
      this.log("오류: SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY가 비어 있음");
      this.emit();
      return;
    }

    // start마다 새 클라이언트를 만든다. 이전 채널이 정리되는 중이어도 섞이지 않는다.
    const db = createClient(this.config.supabaseUrl, this.config.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const channel = db.channel(LOBBY_TOPIC, {
      config: { presence: { key: this.me.id }, broadcast: { self: false } },
    });
    this.db = db;
    this.channel = channel;
    this.relay = new SupabaseRelay(channel, this.me.id);

    channel.on("presence", { event: "sync" }, () => {
      if (!alive()) return;
      this.peers.clear();
      for (const [key, metas] of Object.entries(channel.presenceState())) {
        if (key === this.me.id || metas.length === 0) continue;
        const info = toPeerInfo(key, metas[metas.length - 1]);
        if (info) this.peers.set(key, info);
      }
      this.emit();
    });

    channel.on("broadcast", { event: SIGNAL_EVENT }, ({ payload }) => {
      if (!alive()) return;
      const message = toRelayMessage(payload);
      if (message && message.to === this.me.id) this.run(() => this.handleSignal(message));
    });

    channel.subscribe((status) => {
      if (!alive()) return;
      this.log(`로비 상태: ${status}`);
      this.subscribed = status === "SUBSCRIBED";
      this.lobby = this.subscribed ? "로비 접속됨" : `로비: ${status}`;
      if (this.subscribed) this.track();
      this.emit();
    });

    this.watchdog = setInterval(() => this.check(), WATCH_INTERVAL_MS);

    this.run(async () => {
      const ip = await probePublicIp();
      if (!alive()) return;
      this.me.ip = ip;
      this.ipProbed = true;
      this.log(`내 공인 주소: ${ip ?? "확인 실패"}`);
      if (this.subscribed) this.track();
      this.emit();
    });
  }

  stop(): void {
    this.gen++;
    this.close();
    this.peers.clear();
    this.subscribed = false;
    const db = this.db;
    this.db = null;
    this.channel = null;
    if (db) void db.removeAllChannels();
    this.lobby = "연결 끊김";
    this.emit();
  }

  /** 열려 있는 연결과 중계, 타이머, 공유 중인 화면, 받은 파일 주소를 모두 정리한다 */
  private close(): void {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
    this.relay?.close();
    this.relay = null;
    this.attempts.clear();
    this.opening.clear();
    for (const stream of this.shares.values()) stopStream(stream);
    this.shares.clear();
    for (const peerId of [...this.conns.keys()]) {
      for (const type of CONNECTION_TYPES) this.dropConn(peerId, type);
    }
    this.conns.clear();
    this.transfers.clear();
    this.unstableSince.clear();
    this.views.clear();
    for (const f of this.files) URL.revokeObjectURL(f.url);
    this.files = [];
    this.messages = [];
  }

  // ===== 연결 =====

  /** 상대의 공인 IP가 내 것과 같은지 (같으면 같은 네트워크 방식으로 연결한다) */
  isSameNetwork(peer: PeerInfo): boolean {
    return Boolean(this.me.ip && peer.ip && this.me.ip === peer.ip);
  }

  /** 이 네트워크에서 UDP가 열려 있는지, 공인 포트가 일정한지 확인하고 결과를 로그에 남긴다 */
  testNetwork(): void {
    if (this.networkTesting) return;
    this.networkTesting = true;
    this.log("네트워크 시험 시작 (공개 STUN 서버 3곳)");
    this.emit();
    this.run(async () => {
      try {
        for (const line of describeReport(await runNetworkTest())) this.log(`[네트워크 시험] ${line}`);
      } finally {
        this.networkTesting = false;
        this.emit();
      }
    });
  }

  /** 상대와 맺어 둔 연결. 없으면 undefined */
  get<K extends ConnectionType>(peerId: string, type: K): ConnectionTypes[K] | undefined {
    return this.conns.get(peerId)?.[type];
  }

  /** 목록에서 상대를 눌렀을 때 */
  connect(peerId: string): void {
    this.run(() => this.open(peerId, "tcp"));
  }

  ping(peerId: string): void {
    const transfer = this.transfers.get(peerId);
    if (transfer) this.run(() => transfer.send(Message.ping(performance.now())));
  }

  /** 연결된 상대에게 텍스트를 보낸다. 보냈으면 true */
  async sendText(peerId: string, text: string): Promise<boolean> {
    const transfer: MessageTransfer | undefined = this.transfers.get(peerId);
    if (!transfer || !this.get(peerId, "tcp")?.connection.isArrive()) {
      this.log(`[${this.tag(peerId)}] 메시지 보내기 실패: 연결되지 않음`);
      return false;
    }
    try {
      await transfer.send(Message.text(text));
    } catch (e) {
      this.log(`[${this.tag(peerId)}] 메시지 보내기 실패: ${errorMessage(e)}`);
      return false;
    }
    this.addMessage(peerId, true, text);
    return true;
  }

  /** 연결된 상대에게 파일 하나를 보낸다. 큰 파일은 조각으로 나누어 보내고, 진행 상황은 fileNote에 남는다. */
  sendFile(peerId: string, file: File): void {
    const transfer = this.transfers.get(peerId);
    if (!transfer || !this.get(peerId, "tcp")?.connection.isArrive()) {
      this.log(`[${this.tag(peerId)}] 파일 보내기 실패: 연결되지 않음`);
      return;
    }
    const note = (ok: boolean, text: string): void => this.setView(peerId, { fileNote: { ok, text } });
    note(true, `읽는 중: ${file.name}`);
    this.run(async () => {
      try {
        const data = await file.arrayBuffer();
        this.log(`[${this.tag(peerId)}] 파일 보내기 시작: ${file.name} (${formatBytes(data.byteLength)})`);
        const startedAt = performance.now();
        let percent = -1;
        await transfer.send(Message.file(data, file.name || "이름 없음", file.type), (sent, total) => {
          const p = total === 0 ? 100 : Math.floor((sent / total) * 100);
          if (p === percent) return; // 퍼센트가 바뀔 때만 화면을 갱신한다
          percent = p;
          note(true, `보내는 중: ${file.name} (${p}%)`);
        });
        note(true, `보냄: ${file.name} (${formatBytes(file.size)})`);
        this.log(`[${this.tag(peerId)}] 파일 보냄: ${file.name} (${formatBytes(file.size)}, ${((performance.now() - startedAt) / 1000).toFixed(1)}초)`);
      } catch (e) {
        this.log(`[${this.tag(peerId)}] 파일 보내기 실패: ${errorMessage(e)}`);
        note(false, `보내기 실패: ${errorMessage(e)}`);
      }
    });
  }

  /** 연결된 상대에게 내 화면을 공유한다. 버튼 클릭 핸들러 안에서 바로 호출해야 한다. */
  startScreenShare(peerId: string): void {
    if (!this.get(peerId, "tcp")?.connection.isArrive() || this.shares.has(peerId)) return;
    // getDisplayMedia는 사용자 클릭 직후에만 허용되므로, 아래 어떤 await보다 먼저 부른다.
    let capture: Promise<MediaStream>;
    try {
      capture = navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    } catch (e) {
      this.setView(peerId, { screenNote: `화면 공유 실패: ${errorMessage(e)}` });
      return;
    }
    this.run(async () => {
      let stream: MediaStream | null = null;
      try {
        stream = await capture;
        const track = stream.getVideoTracks()[0];
        if (!track) throw new Error("영상 트랙이 없음");
        const size = track.getSettings();
        this.log(`[${this.tag(peerId)}] 화면 캡처 시작 (${size.width ?? "?"}x${size.height ?? "?"}) → 영상 연결 확인`);
        this.setView(peerId, { screenNote: "영상 연결 중…" });
        const reused = this.get(peerId, "udp")?.connection.isArrive() === true;
        const video = await this.ensureUdp(peerId);
        this.log(`[${this.tag(peerId)}] 영상 연결 ${reused ? "재사용" : "준비됨"} → 영상 올리는 중`);
        await video.publish(stream);
        this.shares.set(peerId, stream);
        track.onended = () => this.stopScreenShare(peerId); // 브라우저의 "공유 중지"
        this.log(`[${this.tag(peerId)}] 화면 공유 시작`);
        this.setView(peerId, { sharing: true, screenNote: undefined });
      } catch (e) {
        if (stream) stopStream(stream);
        const text = e instanceof DOMException && e.name === "NotAllowedError" ? "공유가 취소됨" : errorMessage(e);
        this.log(`[${this.tag(peerId)}] 화면 공유 실패: ${text}`);
        this.setView(peerId, { sharing: false, screenNote: `화면 공유 실패: ${text}` });
      }
    });
  }

  stopScreenShare(peerId: string): void {
    const stream = this.shares.get(peerId);
    this.shares.delete(peerId);
    if (stream) stopStream(stream);
    this.setView(peerId, { sharing: false });
    if (!stream) return;
    this.log(`[${this.tag(peerId)}] 화면 공유 중지`);
    // 영상 쪽의 멈춤 알림(mute)은 몇 초 늦게 오므로, tcp로도 바로 알린다
    this.run(async () => {
      await Promise.allSettled([
        this.get(peerId, "udp")?.unpublish(),
        this.transfers.get(peerId)?.send(Message.notice(SCREEN_OFF)),
      ]);
    });
  }

  // ===== 연결 맺기 =====

  /** 내가 먼저 거는 쪽으로 연결 한 건을 맺는다 */
  private async open(peerId: string, type: ConnectionType): Promise<void> {
    const peer = this.peers.get(peerId);
    // 연결 방식은 거는 쪽만 정한다: 상대 공인 IP가 내 공인 IP와 같으면 같은 네트워크 방식
    const local = peer ? this.isSameNetwork(peer) : false;
    const attempt = this.newAttempt(peerId, type, newId(), true);
    this.log(`[${this.tag(peerId)}] ${type} 연결 시도 (${MODE_TEXT[local ? "local" : "punch"]})`);
    if (type === "tcp") this.setView(peerId, { state: "connecting", reason: undefined, mode: local ? "local" : "punch" });
    await this.establish(peerId, type, attempt, local);
  }

  /** 상대가 보낸 offer/answer를 알맞은 중계에 넘긴다 */
  private async handleSignal(message: RelayMessage): Promise<void> {
    const key = relayKey(message.from, message.connection);
    const current = this.attempts.get(key);
    if (message.type === "answer") {
      if (current?.isCaller && current.route.sid === message.sid) {
        this.log(`[${this.tag(message.from)}] ${message.connection} answer 수신`);
        current.answered = true;
        this.relay?.deliver(message);
      }
      return;
    }
    // 양쪽이 동시에 누른 경우: id가 작은 쪽의 offer만 살린다
    if (current?.isCaller && !current.answered && this.me.id < message.from) {
      this.log(`동시 연결 시도: 내 ${message.connection} offer를 유지`);
      return;
    }
    const attempt = this.newAttempt(message.from, message.connection, message.sid, false);
    // 받는 쪽은 판단하지 않고 거는 쪽이 offer에 실어 보낸 방식을 따른다
    const local = message.local === true;
    this.log(`[${this.tag(message.from)}] ${message.connection} offer 수신 (${MODE_TEXT[local ? "local" : "punch"]}) → answer 생성`);
    if (message.connection === "tcp") {
      this.setView(message.from, { state: "connecting", reason: undefined, mode: local ? "local" : "punch" });
    }
    // 받은 offer는 쌓아 두지 않고 연결을 맺는 쪽으로 바로 넘긴다
    await this.establish(message.from, message.connection, attempt, local, message.sdp);
  }

  /** 펀칭을 끝내 연결을 보관한다. 실패는 화면 상태에 남기고, 성공했는지만 돌려준다. */
  private async establish(peerId: string, type: ConnectionType, attempt: Attempt, local: boolean, offer?: string): Promise<boolean> {
    const key = relayKey(peerId, type);
    const superseded = (): boolean => this.attempts.get(key) !== attempt;
    try {
      if (!this.relay) throw new Error("로비에 접속되지 않음");
      const handshake: Handshake = { relay: this.relay, route: attempt.route, isCaller: attempt.isCaller, offer };
      switch (type) {
        case "tcp": {
          const conn = await ConnectionFactory.creators.tcp(handshake, local, this.connLog(peerId, type));
          if (superseded()) {
            conn.connection.close();
            return false;
          }
          this.attachTcp(peerId, conn, attempt.isCaller);
          return true;
        }
        case "udp": {
          const conn = await ConnectionFactory.creators.udp(handshake, local, this.connLog(peerId, type));
          if (superseded()) {
            conn.connection.close();
            return false;
          }
          this.attachUdp(peerId, conn);
          return true;
        }
        default: {
          // 새 연결 종류를 추가하고 여기서 빠뜨리면 컴파일 에러가 난다
          const unreachable: never = type;
          throw new Error(`알 수 없는 연결 종류: ${String(unreachable)}`);
        }
      }
    } catch (e) {
      if (superseded()) return false; // 새 시도로 바뀌어 중단된 것이므로 알리지 않는다
      const reason = errorMessage(e);
      this.log(`[${this.tag(peerId)}] ${type} 연결 실패: ${reason}`);
      if (type === "tcp") this.setView(peerId, { state: "failed", reason });
      else this.setView(peerId, { screenNote: `영상 연결 실패: ${reason}` });
      return false;
    } finally {
      if (!superseded()) this.attempts.delete(key);
      this.relay?.cancel(attempt.route);
    }
  }

  private attachTcp(peerId: string, conn: DataPunchConnection, isCaller: boolean): void {
    this.dropConn(peerId, "tcp");
    this.setConn(peerId, "tcp", conn);
    const transfer = new MessageTransfer(conn);
    transfer.handle((m) => this.onMessage(peerId, m));
    this.transfers.set(peerId, transfer);
    this.log(`[${this.tag(peerId)}] tcp 연결됨`);
    this.setView(peerId, { state: "connected", reason: undefined, unstable: false });
    if (isCaller) this.ping(peerId);
  }

  private attachUdp(peerId: string, conn: VideoPunchConnection): void {
    this.dropConn(peerId, "udp");
    this.setConn(peerId, "udp", conn);
    conn.onStream((stream: MediaStream | null) => {
      this.log(`[${this.tag(peerId)}] 상대 화면 ${stream ? "수신 시작" : "멈춤"} (영상 연결 알림)`);
      this.setView(peerId, { remoteScreen: stream });
    });
    this.log(`[${this.tag(peerId)}] udp(영상) 연결됨`);
  }

  /** 영상 연결이 있으면 그것을, 없으면 새로 맺어서 돌려준다 */
  private async ensureUdp(peerId: string): Promise<VideoPunchConnection> {
    const current = this.get(peerId, "udp");
    if (current?.connection.isArrive()) return current;
    const key = relayKey(peerId, "udp");
    let pending = this.opening.get(key);
    if (!pending) {
      pending = this.open(peerId, "udp").finally(() => this.opening.delete(key));
      this.opening.set(key, pending);
    }
    await pending;
    const conn = this.get(peerId, "udp");
    if (!conn) throw new Error("영상 연결 실패");
    return conn;
  }

  private newAttempt(peerId: string, type: ConnectionType, sid: string, isCaller: boolean): Attempt {
    if (!this.relay) throw new Error("로비에 접속되지 않음");
    const key = relayKey(peerId, type);
    const previous = this.attempts.get(key);
    if (previous) this.relay.cancel(previous.route); // 같은 종류로 진행 중이던 시도는 중단한다
    const attempt: Attempt = { route: { peer: peerId, connection: type, sid }, isCaller, answered: false };
    this.attempts.set(key, attempt);
    return attempt;
  }

  // ===== 연결 보관 =====

  private setConn<K extends ConnectionType>(peerId: string, type: K, conn: ConnectionTypes[K]): void {
    const entry: Partial<ConnectionTypes> = this.conns.get(peerId) ?? {};
    entry[type] = conn;
    this.conns.set(peerId, entry);
  }

  private dropConn(peerId: string, type: ConnectionType): void {
    const entry = this.conns.get(peerId);
    const conn = entry?.[type];
    if (!entry || !conn) return;
    delete entry[type];
    this.unstableSince.delete(relayKey(peerId, type));
    conn.connection.close();
    if (type === "tcp") {
      this.transfers.get(peerId)?.dispose();
      this.transfers.delete(peerId);
    }
    if (!entry.tcp && !entry.udp) this.conns.delete(peerId);
  }

  /**
   * 열려 있는 연결이 살아 있는지 주기적으로 확인한다. 끊겼으면 정리하고 화면에 알린다.
   * connected가 아니게 되어도 failed, closed가 아니면 DISCONNECT_GRACE_MS 동안은 닫지 않고 복구를 기다린다.
   */
  private check(): void {
    const now = performance.now();
    for (const [peerId, entry] of [...this.conns]) {
      for (const type of CONNECTION_TYPES) {
        const conn = entry[type];
        if (!conn) continue;
        const key = relayKey(peerId, type);
        const { pc } = conn.connection;
        const states = `연결 ${pc.connectionState}, ICE ${pc.iceConnectionState}`;
        if (pc.connectionState === "connected") {
          if (this.unstableSince.delete(key)) {
            this.log(`[${this.tag(peerId)}] ${type} 연결 복구`);
            if (type === "tcp") this.setView(peerId, { unstable: false });
          }
          continue;
        }
        if (pc.connectionState !== "failed" && pc.connectionState !== "closed") {
          const since = this.unstableSince.get(key);
          if (since === undefined) {
            this.unstableSince.set(key, now);
            this.log(`[${this.tag(peerId)}] ${type} 연결 불안정 (${states}) → 복구를 기다림`);
            if (type === "tcp") this.setView(peerId, { unstable: true });
            continue;
          }
          if (now - since < DISCONNECT_GRACE_MS) continue;
        }
        this.dropConn(peerId, type);
        this.log(`[${this.tag(peerId)}] ${type} 연결 끊김 (${states})`);
        if (type === "tcp") this.setView(peerId, { state: "closed", unstable: false, remoteScreen: null });
        if (type === "udp") {
          this.setView(peerId, { remoteScreen: null });
          this.stopScreenShare(peerId);
        }
      }
    }
  }

  // ===== 받은 메시지 =====

  private onMessage(peerId: string, message: Message): void {
    switch (message.type) {
      case "ping": {
        const t = message.data;
        const transfer = this.transfers.get(peerId);
        if (typeof t === "number" && transfer) this.run(() => transfer.send(Message.pong(t)));
        break;
      }
      case "pong": {
        if (typeof message.data !== "number") break;
        const rtt = performance.now() - message.data;
        this.log(`[${this.tag(peerId)}] pong 수신 (왕복 ${rtt.toFixed(1)}ms)`);
        this.setView(peerId, { rtt });
        break;
      }
      case "file":
        if (message.data instanceof ArrayBuffer) this.receiveFile(peerId, message, message.data);
        break;
      case "text":
        if (typeof message.data === "string") this.addMessage(peerId, false, message.data);
        break;
      case "notice":
        // 상대가 화면 공유를 멈췄다고 tcp로 알려 온 경우
        if (message.data === SCREEN_OFF) {
          this.log(`[${this.tag(peerId)}] 상대 화면 멈춤 (tcp 알림)`);
          this.setView(peerId, { remoteScreen: null });
        }
        break;
    }
  }

  private addMessage(peerId: string, mine: boolean, text: string): void {
    const message: ChatMessage = { id: newId(), peerId, peerName: this.tag(peerId), mine, text };
    this.messages = [...this.messages, message];
    this.emit();
  }

  private receiveFile(peerId: string, message: Message, data: ArrayBuffer): void {
    // 받은 내용은 형식을 application/octet-stream으로 고정한다.
    // 상대가 html 등으로 속여 보내도 이 페이지 주소(blob:)에서 실행되지 않고 다운로드만 된다.
    const blob = new Blob([data], { type: "application/octet-stream" });
    const name = message.name ?? "이름 없음";
    this.log(`[${this.tag(peerId)}] 파일 받음: ${name} (${formatBytes(data.byteLength)})`);
    this.files = [
      ...this.files,
      {
        id: newId(),
        from: peerId,
        fromName: this.tag(peerId),
        name,
        mime: message.mime ?? "",
        size: data.byteLength,
        url: URL.createObjectURL(blob),
      },
    ];
    this.emit();
  }

  // ===== 로비 =====

  private track(): void {
    void this.channel?.track({ id: this.me.id, name: this.me.name, device: this.me.device, ip: this.me.ip });
  }

  // ===== 공통 =====

  private setView(peerId: string, patch: Partial<PeerView>): void {
    const view: PeerView = this.views.get(peerId) ?? { state: "connecting" };
    Object.assign(view, patch);
    this.views.set(peerId, view);
    this.emit();
  }

  /** 연결 한 건이 진행되는 과정을 로그에 남기는 함수. 어느 상대의 어느 종류인지 앞에 붙인다. */
  private connLog(peerId: string, type: ConnectionType): (message: string) => void {
    const tag = this.tag(peerId);
    return (message) => this.log(`[${tag}] ${type}: ${message}`);
  }

  private tag(peerId: string): string {
    return this.peers.get(peerId)?.name ?? peerId;
  }

  private log(msg: string): void {
    this.logs = [...this.logs, `[${new Date().toLocaleTimeString()}] ${msg}`].slice(-MAX_LOGS);
    console.log(msg);
    this.emit();
  }

  private run(fn: () => Promise<void>): void {
    fn().catch((e: unknown) => this.log(`오류: ${errorMessage(e)}`));
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const fn of this.listeners) fn();
  }

  private buildSnapshot(): Snapshot {
    const views: Record<string, PeerView> = {};
    for (const [id, v] of this.views) views[id] = { ...v };
    return {
      me: { ...this.me },
      lobby: this.lobby,
      ipProbed: this.ipProbed,
      networkTesting: this.networkTesting,
      peers: [...this.peers.values()],
      views,
      files: this.files,
      messages: this.messages,
      logs: this.logs,
    };
  }
}

const relayKey = (peerId: string, type: ConnectionType): string => `${peerId}:${type}`;

const MODE_TEXT: Record<ConnectionMode, string> = { local: "같은 네트워크 방식", punch: "공인 주소 방식" };

function stopStream(stream: MediaStream): void {
  for (const t of stream.getTracks()) {
    t.onended = null;
    t.stop();
  }
}

// ===== 상대가 보낸 값 검사 (로비는 누구나 쓸 수 있으므로 형태를 확인한다) =====

const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.length > 0 && v.length <= max ? v : null;

function toPeerInfo(key: string, meta: Record<string, unknown>): PeerInfo | null {
  return {
    id: key,
    name: str(meta.name, 40) ?? key,
    device: str(meta.device, 40) ?? "",
    ip: str(meta.ip, 64),
  };
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
