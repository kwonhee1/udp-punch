// 네트워크 시험: 이 네트워크에서 UDP 펀칭이 될 가능성이 있는지 서버를 따로 두지 않고 확인한다.
// 1. UDP가 열려 있는가: 공개 STUN 서버마다 연결을 따로 만들어 응답이 오는지 본다.
// 2. 같은 포트를 주는가: 서로 다른 회사의 STUN 서버 둘을 한 연결에 같이 넣고 공인 포트가 서버마다 달라지는지 본다.
//    공유기(NAT)가 상대마다 다른 포트를 주면, STUN으로 알아낸 포트를 상대에게 알려 줘도 맞지 않아 펀칭이 어렵다.
// 이 시험으로는 들어오는 패킷의 필터링과 구멍이 열려 있는 시간은 알 수 없다. 통과해도 실제 연결은 안 될 수 있다.
// 내 공인 IP(IPv4) 하나만 쓰고, 내부 주소와 IPv6는 읽지도 저장하지도 않는다.

export interface StunServer {
  name: string;
  url: string;
}

export const STUN_TEST_SERVERS: readonly StunServer[] = [
  { name: "Google", url: "stun:stun.l.google.com:19302" },
  { name: "Google 2", url: "stun:stun1.l.google.com:19302" },
  { name: "Cloudflare", url: "stun:stun.cloudflare.com:3478" },
];

/** 포트를 비교할 때 한 연결에 같이 넣는 서버 둘. 서로 다른 회사라 목적지가 확실히 다르다. */
const COMPARE: readonly [string, string] = ["Google", "Cloudflare"];
const GATHER_TIMEOUT_MS = 4000;

/** STUN 서버가 알려 준 내 바깥 IPv4 주소 */
export interface Mapped {
  address: string;
  port: number;
  /** 후보가 나오기까지 걸린 시간 (ms) */
  ms: number;
}

export interface UdpResult {
  server: StunServer;
  /** 응답이 왔는가 */
  ok: boolean;
  /** 첫 응답이 오기까지 걸린 시간 (ms). 응답이 없으면 null */
  ms: number | null;
  /** 응답이 알려 준 바깥 주소 */
  mapped: Mapped | null;
  /** 응답이 없을 때 그 이유 */
  reason: string | null;
}

export type PortVerdict = "same" | "different" | "unknown";

export interface NetworkReport {
  udp: UdpResult[];
  /** 내 공인 IP (IPv4). 응답이 하나도 없으면 null */
  publicIp: string | null;
  /** 두 서버를 한 연결에 같이 넣었을 때 알려 준 바깥 포트들 (서로 다르면 목적지마다 포트가 다른 것) */
  ports: number[];
  verdict: PortVerdict;
  /** 판정이 "판단 불가"일 때 그 이유 */
  unknownReason: string | null;
  conclusion: string;
}

interface Gathered {
  mapped: Mapped[];
  /** 후보 수집 중 브라우저가 알려 준 오류 */
  errors: string[];
}

/** 후보를 모은다. 응답이 없는 서버가 있어도 GATHER_TIMEOUT_MS 안에 끝낸다. IPv6와 내부 주소는 읽지 않는다. */
async function gather(urls: string[]): Promise<Gathered> {
  const pc = new RTCPeerConnection({ iceServers: urls.map((url) => ({ urls: url })) });
  const startedAt: number = performance.now();
  const mapped: Mapped[] = [];
  const errors: string[] = [];
  pc.addEventListener("icecandidate", (e: RTCPeerConnectionIceEvent) => {
    const c: RTCIceCandidate | null = e.candidate;
    if (!c || c.type !== "srflx" || !c.address || c.port == null) return;
    if (c.address.includes(":")) return; // IPv6는 쓰지 않는다
    mapped.push({ address: c.address, port: c.port, ms: Math.round(performance.now() - startedAt) });
  });
  pc.addEventListener("icecandidateerror", (e: Event) => {
    const err = e as RTCPeerConnectionIceErrorEvent;
    errors.push(`${err.errorCode} ${err.errorText}`.trim());
  });
  try {
    pc.createDataChannel("net-test");
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise<void>((resolve) => {
      const timer: ReturnType<typeof setTimeout> = setTimeout(resolve, GATHER_TIMEOUT_MS);
      pc.addEventListener("icegatheringstatechange", () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  } finally {
    pc.close();
  }
  return { mapped, errors };
}

/** 서버 하나에 UDP 요청을 보내 응답이 오는지 본다. 안 되면 이유를 남긴다. */
export async function probeServer(server: StunServer): Promise<UdpResult> {
  try {
    const { mapped, errors } = await gather([server.url]);
    if (mapped.length > 0) return { server, ok: true, ms: mapped[0].ms, mapped: mapped[0], reason: null };
    const detail: string = errors.length > 0 ? `브라우저 오류 ${errors[0]}` : `${GATHER_TIMEOUT_MS / 1000}초 안에 응답이 없음`;
    return { server, ok: false, ms: null, mapped: null, reason: detail };
  } catch (e) {
    return { server, ok: false, ms: null, mapped: null, reason: `시험을 시작하지 못함: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** 모은 결과를 판정한다 (브라우저와 무관한 계산) */
export function analyze(udp: UdpResult[], shared: Mapped[]): Omit<NetworkReport, "udp"> {
  const publicIp: string | null = udp.find((u) => u.mapped)?.mapped?.address ?? null;
  const ports: number[] = [...new Set(shared.map((m) => m.port))];
  const failed: string[] = COMPARE.filter((name) => udp.find((u) => u.server.name === name)?.ok !== true);
  const distinct: Set<string> = new Set(shared.map((m) => `${m.address}:${m.port}`));

  let verdict: PortVerdict = "unknown";
  let unknownReason: string | null = null;
  if (failed.length > 0) unknownReason = `${failed.join(", ")}가 응답하지 않아 포트를 비교할 수 없음`;
  else if (distinct.size === 0) unknownReason = "비교용 연결에서 응답이 오지 않음";
  else verdict = distinct.size >= 2 ? "different" : "same";

  const okCount: number = udp.filter((u) => u.ok).length;
  let conclusion: string;
  if (okCount === 0) conclusion = "UDP가 막혀 있어 연결할 수 없습니다. 모든 서버에서 응답이 없었습니다.";
  else if (verdict === "different") conclusion = "공인 주소가 상대마다 달라집니다. 이 네트워크가 먼저 거는 쪽이면 연결이 어렵습니다.";
  else if (verdict === "unknown") conclusion = `포트를 비교하지 못했습니다. 이유: ${unknownReason}. 다시 시험해 보세요.`;
  else conclusion = "UDP가 열려 있고 공인 포트가 일정합니다. 그래도 상대 네트워크나 패킷 필터링 때문에 안 될 수 있습니다.";
  return { publicIp, ports, verdict, unknownReason, conclusion };
}

export async function runNetworkTest(): Promise<NetworkReport> {
  const udp: UdpResult[] = [];
  for (const server of STUN_TEST_SERVERS) udp.push(await probeServer(server));
  const urls: string[] = COMPARE.map((name) => STUN_TEST_SERVERS.find((s) => s.name === name)?.url).filter((u): u is string => u !== undefined);
  let shared: Mapped[] = [];
  try {
    shared = (await gather(urls)).mapped;
  } catch {
    // 비교용 연결을 못 만들면 shared가 비어 "판단 불가"로 나온다
  }
  return { udp, ...analyze(udp, shared) };
}

/** 결과를 화면의 로그에 남길 줄로 바꾼다 */
export function describeReport(r: NetworkReport): string[] {
  const lines: string[] = [];
  lines.push("UDP: " + r.udp.map((u) => (u.ok ? `${u.server.name} 응답 ${u.ms}ms` : `${u.server.name} 실패 (이유: ${u.reason})`)).join(" / "));
  if (r.publicIp) lines.push(`공인 IP: ${r.publicIp}`);
  if (r.verdict === "same") lines.push("같은 포트: 예");
  else if (r.verdict === "different") lines.push(r.ports.length >= 2 ? `같은 포트: 아니오 (서버마다 포트가 다름: ${r.ports.join(" / ")})` : "같은 포트: 아니오 (서버마다 공인 IP가 다름)");
  else lines.push(`같은 포트: 판단 불가 (이유: ${r.unknownReason})`);
  lines.push(`결론: ${r.conclusion}`);
  return lines;
}
