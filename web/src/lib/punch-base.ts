// UdpPunchConnection과 LocalConnection이 같이 쓰는 부분. offer/answer를 만들고, 중계로 SDP를 주고받고, 펀칭이 끝날 때까지 기다린다.
// 두 클래스는 상대에게 보내는 ICE 후보를 거르는 규칙(local)만 다르다.

import type { Handshake, WebRtcConnection } from "./connection";
import { STUN_SERVERS, describePairs, describeSdpCandidates, describeTransport, filterCandidates, isHostCandidate, waitGathering } from "./ice";

/** 이 시간 안에 연결이 완료되지 않으면 실패로 끝낸다 */
export const TIMEOUT_MS = 20_000;

/** 후보 확인(checking)을 시작한 뒤 이 시각마다 후보 쌍의 상태를 남긴다. 실패한 뒤에는 브라우저가 후보 쌍 기록을 지워서 볼 수 없다. */
const SNAPSHOT_AT_MS: readonly number[] = [3000, 8000, 13000];

export abstract class PunchBase implements WebRtcConnection {
  readonly pc: RTCPeerConnection;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private startedAt = 0;
  private snapshots: ReturnType<typeof setTimeout>[] = [];

  /**
   * @param local true면 내부 주소(host 후보)까지 상대에게 보내고(같은 네트워크 방식),
   *              false면 host 후보를 빼고 공인 주소로만 펀칭한다.
   * @param log   연결이 진행되는 과정을 한 줄씩 남긴다 (화면의 로그 패널에 보인다)
   */
  protected constructor(
    readonly local: boolean,
    private readonly log: (message: string) => void = () => undefined,
  ) {
    this.pc = new RTCPeerConnection({ iceServers: STUN_SERVERS });
    this.watchEvents();
  }

  async run(handshake: Handshake, afterRemote?: () => void): Promise<void> {
    this.startedAt = performance.now();
    this.note(`시작: ${handshake.isCaller ? "거는 쪽" : "받는 쪽"}, ${this.local ? "같은 네트워크 방식" : "공인 주소 방식"}`);
    const timeout = new Promise<never>((_, reject) => {
      this.timer = setTimeout(() => reject(new Error("시간 초과")), TIMEOUT_MS);
    });
    // 시간 초과가 먼저 끝나 이 Promise가 처리되지 않아도 오류로 보고되지 않게 한다
    timeout.catch(() => undefined);
    try {
      await Promise.race([this.exchange(handshake, afterRemote).then(() => this.connected()), timeout]);
      this.note("연결 완료");
      await this.logSelectedPair();
    } catch (e) {
      this.note(`실패: ${e instanceof Error ? e.message : String(e)}`);
      await this.logPairs();
      this.close();
      throw e;
    } finally {
      this.clearTimer();
      handshake.relay.cancel(handshake.route); // 아직 answer를 기다리는 중이었다면 끝낸다
    }
  }

  isArrive(): boolean {
    return this.pc.connectionState === "connected";
  }

  close(): void {
    this.clearTimer();
    this.stopSnapshots();
    this.pc.close();
  }

  private async exchange(handshake: Handshake, afterRemote?: () => void): Promise<void> {
    const { relay, route } = handshake;
    if (handshake.isCaller) {
      // answer를 기다리는 자리를 offer를 보내기 전에 만들어 둔다 (보낸 직후 도착해도 놓치지 않게)
      const waiting = relay.waitAnswer(route);
      waiting.catch(() => undefined); // 보내기가 실패해 기다리지 않게 되어도 오류로 보고되지 않게 한다
      const offerSdp = await this.makeOffer();
      this.note(`offer 보냄 (보내는 후보: ${describeSdpCandidates(offerSdp)})`);
      await relay.send(route, { type: "offer", sdp: offerSdp, local: this.local });
      const answer = await waiting;
      if (answer.type !== "answer") throw new Error("answer가 아닌 메시지를 받음");
      this.note(`answer 받음 (상대 후보: ${describeSdpCandidates(answer.sdp)}) → 펀칭 시작`);
      await this.pc.setRemoteDescription({ type: "answer", sdp: answer.sdp });
    } else {
      const offerSdp = handshake.offer;
      if (offerSdp === undefined) throw new Error("받은 offer가 없음");
      this.note(`offer 받음 (상대 후보: ${describeSdpCandidates(offerSdp)})`);
      const answerSdp = await this.makeAnswer(offerSdp, afterRemote);
      this.note(`answer 보냄 (보내는 후보: ${describeSdpCandidates(answerSdp)}) → 펀칭 시작`);
      await relay.send(route, { type: "answer", sdp: answerSdp });
    }
  }

  /** 거는 쪽: offer를 만들고 후보 수집이 끝난 SDP를 돌려준다. */
  private async makeOffer(): Promise<string> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await waitGathering(this.pc);
    return this.restrict(this.pc.localDescription?.sdp ?? "");
  }

  /** 받는 쪽: 상대의 offer를 적용하고 answer를 만들어 후보 수집이 끝난 SDP를 돌려준다. */
  private async makeAnswer(offerSdp: string, afterRemote?: () => void): Promise<string> {
    await this.pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
    afterRemote?.();
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await waitGathering(this.pc);
    return this.restrict(this.pc.localDescription?.sdp ?? "");
  }

  /** 상대에게 보낼 후보를 방식에 맞게 거른다. 보낼 후보가 하나도 없으면 예외. */
  private restrict(sdp: string): string {
    const { sdp: out, kept } = filterCandidates(sdp, (line) => this.local || !isHostCandidate(line));
    if (kept === 0) throw new Error(this.local ? "후보 없음" : "공인 주소 후보 없음 (STUN 응답 실패)");
    return out;
  }

  /** DTLS까지 연결되어 데이터와 영상을 주고받을 수 있을 때까지 기다린다 */
  private connected(): Promise<void> {
    if (this.pc.connectionState === "connected") return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const onChange = (): void => {
        const s: RTCPeerConnectionState = this.pc.connectionState;
        if (s === "connected") {
          this.pc.removeEventListener("connectionstatechange", onChange);
          resolve();
        } else if (s === "failed" || s === "closed") {
          this.pc.removeEventListener("connectionstatechange", onChange);
          reject(new Error("연결 실패"));
        }
      };
      this.pc.addEventListener("connectionstatechange", onChange);
    });
  }

  /** 시작한 뒤 흐른 시간을 붙여 한 줄 남긴다 */
  private note(message: string): void {
    this.log(`+${Math.round(performance.now() - this.startedAt)}ms ${message}`);
  }

  /** 연결 상태가 바뀔 때마다, 후보가 모일 때마다 남긴다 */
  private watchEvents(): void {
    const { pc } = this;
    pc.addEventListener("icegatheringstatechange", () => this.note(`후보 수집: ${pc.iceGatheringState}`));
    pc.addEventListener("iceconnectionstatechange", () => {
      this.note(`ICE 연결: ${pc.iceConnectionState}`);
      if (pc.iceConnectionState === "checking") this.startSnapshots();
    });
    pc.addEventListener("connectionstatechange", () => {
      this.note(`연결: ${pc.connectionState}`);
      if (pc.connectionState === "connected" || pc.connectionState === "failed" || pc.connectionState === "closed") this.stopSnapshots();
    });
    pc.addEventListener("icecandidate", (e) => {
      const c = e.candidate;
      if (c) this.note(`내 후보: ${c.type} ${c.address ?? "?"}:${c.port ?? "?"}/${c.protocol ?? "?"}${c.relatedAddress ? ` (내부 ${c.relatedAddress})` : ""}`);
    });
    pc.addEventListener("icecandidateerror", (e) => {
      const err = e as RTCPeerConnectionIceErrorEvent;
      this.note(`후보 수집 오류: ${err.errorCode} ${err.errorText} ${err.url}`);
    });
  }

  /** 연결에 성공했을 때 어떤 후보 쌍으로 이어졌는지 남긴다 */
  private async logSelectedPair(): Promise<void> {
    const pairs = await describePairs(this.pc);
    const used = pairs.filter((p) => p.startsWith("succeeded"));
    this.note(`성공한 후보 쌍: ${used.length > 0 ? used.join(" | ") : "알 수 없음"}`);
  }

  /** 실패했을 때 후보 쌍마다 확인 패킷을 보냈는지, 응답이 왔는지 남긴다 (원인을 좁히는 데 쓴다) */
  private async logPairs(): Promise<void> {
    try {
      const pairs = await describePairs(this.pc);
      if (pairs.length === 0) this.note("후보 쌍 기록이 없음 (연결이 failed가 되면 브라우저가 기록을 지운다. 위의 '진행 중' 줄을 볼 것)");
      for (const p of pairs) this.note(`후보 쌍: ${p}`);
      this.note(`상태: 연결 ${this.pc.connectionState}, ICE ${this.pc.iceConnectionState}, 수집 ${this.pc.iceGatheringState}`);
    } catch {
      // 이미 닫힌 연결이면 통계를 못 읽는다
    }
  }

  /** checking이 시작된 뒤 정해 둔 시각마다 후보 쌍과 전송 상태를 남긴다 */
  private startSnapshots(): void {
    if (this.snapshots.length > 0) return;
    this.snapshots = SNAPSHOT_AT_MS.map((ms) => setTimeout(() => void this.logProgress(ms), ms));
  }

  private stopSnapshots(): void {
    for (const t of this.snapshots) clearTimeout(t);
    this.snapshots = [];
  }

  /** 확인이 진행되는 도중의 모습: 어느 후보 쌍으로 몇 번 보냈고 응답이 왔는지 */
  private async logProgress(ms: number): Promise<void> {
    try {
      const [pairs, transport] = await Promise.all([describePairs(this.pc), describeTransport(this.pc)]);
      this.note(`진행 중 (확인 시작 ${ms / 1000}초 뒤): ${transport}`);
      if (pairs.length === 0) this.note("  후보 쌍 없음");
      for (const p of pairs) this.note(`  후보 쌍: ${p}`);
    } catch {
      // 이미 닫힌 연결이면 통계를 못 읽는다
    }
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
