// 네트워크 시험: 이 네트워크에서 UDP 펀칭이 될 가능성이 있는지 서버를 따로 두지 않고 확인한다.
// 1. UDP가 열려 있는가: 공개 STUN 서버마다 연결을 따로 만들어 응답이 오는지 본다.
// 2. 같은 포트를 주는가: 서로 다른 회사의 STUN 서버 둘을 한 연결에 같이 넣고 공인 포트가 서버마다 달라지는지 본다.
//    공유기(NAT)가 상대마다 다른 포트를 주면, STUN으로 알아낸 포트를 상대에게 알려 줘도 맞지 않아 펀칭이 어렵다.
// 이 시험으로는 들어오는 패킷의 필터링과 구멍이 열려 있는 시간은 알 수 없다. 통과해도 실제 연결은 안 될 수 있다.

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

/** STUN 서버가 알려 준 내 바깥 주소 */
export interface Mapped {
  address: string;
  port: number;
  /** 내부 포트 (브라우저가 알려 주지 않으면 null) */
  internalPort: number | null;
  /** 내부 주소 (브라우저가 숨기면 null) */
  internalAddress: string | null;
  /** 후보가 나오기까지 걸린 시간 (ms) */
  ms: number;
}

export interface UdpResult {
  server: StunServer;
  ok: boolean;
  ipv4: Mapped | null;
  ipv6: Mapped | null;
}

export type PortVerdict = "same" | "different" | "unknown";

export interface NetworkReport {
  udp: UdpResult[];
  /** 두 서버를 한 연결에 같이 넣었을 때 나온 IPv4 바깥 주소들 (서로 다르면 목적지마다 포트가 다른 것) */
  shared: Mapped[];
  verdict: PortVerdict;
  /** 내부 포트가 바깥 포트와 같은가 (알 수 없으면 null) */
  portKept: boolean | null;
  internalKind: string | null;
  conclusion: string;
}

/** 후보를 모은다. 응답이 없는 서버가 있어도 GATHER_TIMEOUT_MS 안에 끝낸다. */
async function gather(urls: string[]): Promise<Mapped[]> {
  const pc = new RTCPeerConnection({ iceServers: urls.map((url) => ({ urls: url })) });
  const startedAt: number = performance.now();
  const found: Mapped[] = [];
  pc.addEventListener("icecandidate", (e: RTCPeerConnectionIceEvent) => {
    const c: RTCIceCandidate | null = e.candidate;
    if (!c || c.type !== "srflx" || !c.address || c.port == null) return;
    found.push({
      address: c.address,
      port: c.port,
      internalPort: c.relatedPort ?? null,
      internalAddress: c.relatedAddress && c.relatedAddress !== "0.0.0.0" ? c.relatedAddress : null,
      ms: Math.round(performance.now() - startedAt),
    });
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
  return found;
}

const isV6 = (m: Mapped): boolean => m.address.includes(":");

/** 모은 결과를 판정한다 (브라우저와 무관한 계산) */
export function analyze(udp: UdpResult[], shared: Mapped[]): Omit<NetworkReport, "udp" | "shared"> {
  const comparable: boolean = COMPARE.every((name) => udp.find((u) => u.server.name === name)?.ok === true);
  const distinct: Set<string> = new Set(shared.filter((m) => !isV6(m)).map((m) => `${m.address}:${m.port}`));
  let verdict: PortVerdict = "unknown";
  if (comparable && distinct.size >= 2) verdict = "different";
  else if (comparable && distinct.size === 1) verdict = "same";

  const first: Mapped | undefined = udp.map((u) => u.ipv4).find((m): m is Mapped => m !== null);
  const portKept: boolean | null = first && first.internalPort !== null ? first.internalPort === first.port : null;
  const internalKind: string | null = first ? classifyInternal(first.internalAddress) : null;

  const okCount: number = udp.filter((u) => u.ok).length;
  let conclusion: string;
  if (okCount === 0) conclusion = "UDP가 막혀 있습니다. 이 네트워크에서는 연결할 수 없습니다.";
  else if (verdict === "different") conclusion = "공인 포트가 상대마다 달라집니다. 이 네트워크가 먼저 거는 쪽이면 연결이 어렵습니다.";
  else if (verdict === "unknown") conclusion = "응답하지 않은 서버가 있어 포트를 비교하지 못했습니다. 다시 시험해 보세요.";
  else conclusion = "UDP가 열려 있고 공인 포트가 일정합니다. 그래도 상대 네트워크나 패킷 필터링 때문에 안 될 수 있습니다.";
  return { verdict, portKept, internalKind, conclusion };
}

/** 내부 주소가 어떤 종류인지. 통신사 NAT를 쓰는지 짐작하는 데 쓴다. */
export function classifyInternal(address: string | null): string | null {
  if (!address) return null;
  if (address.includes(":")) return "IPv6";
  const p: number[] = address.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n))) return null;
  const [a, b, c] = p;
  if (a === 192 && b === 0 && c === 0) return "통신사 IPv4 변환 대역 (192.0.0.x)";
  if (a === 100 && b >= 64 && b <= 127) return "통신사 공용 NAT 대역 (100.64.x.x)";
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return "사설 주소 (공유기 뒤)";
  return "그 밖의 주소";
}

export async function runNetworkTest(): Promise<NetworkReport> {
  const udp: UdpResult[] = [];
  for (const server of STUN_TEST_SERVERS) {
    const found: Mapped[] = await gather([server.url]);
    udp.push({ server, ok: found.length > 0, ipv4: found.find((m) => !isV6(m)) ?? null, ipv6: found.find(isV6) ?? null });
  }
  const urls: string[] = COMPARE.map((name) => STUN_TEST_SERVERS.find((s) => s.name === name)?.url).filter((u): u is string => u !== undefined);
  const shared: Mapped[] = await gather(urls);
  return { udp, shared, ...analyze(udp, shared) };
}

const addr = (m: Mapped): string => (isV6(m) ? `[${m.address}]:${m.port}` : `${m.address}:${m.port}`);

/** 결과를 화면의 로그에 남길 줄로 바꾼다 */
export function describeReport(r: NetworkReport): string[] {
  const lines: string[] = [];
  lines.push(
    "UDP: " +
      r.udp.map((u) => (u.ok ? `${u.server.name} 응답 ${(u.ipv4 ?? u.ipv6)?.ms}ms` : `${u.server.name} 응답 없음`)).join(" / "),
  );
  const v4: Mapped | null = r.udp.map((u) => u.ipv4).find((m): m is Mapped => m !== null) ?? null;
  if (v4) lines.push(`공인 주소: ${addr(v4)}`);
  const v6: Mapped | null = r.udp.map((u) => u.ipv6).find((m): m is Mapped => m !== null) ?? null;
  lines.push(v6 ? `IPv6: 있음 ${addr(v6)}` : "IPv6: 없음");
  if (r.verdict === "same") lines.push(`같은 포트: 예 (비교용 연결에서 두 서버 모두 ${addr(r.shared.filter((m) => !isV6(m))[0])})`);
  else if (r.verdict === "different") lines.push(`같은 포트: 아니오 (비교용 연결에서 ${r.shared.filter((m) => !isV6(m)).map(addr).join(" / ")})`);
  else lines.push("같은 포트: 판단 불가");
  if (r.portKept !== null && v4) lines.push(`포트 보존: ${r.portKept ? "예" : "아니오"} (내부 ${v4.internalPort} → 공인 ${v4.port})`);
  if (r.internalKind) lines.push(`내부 주소: ${r.internalKind}`);
  lines.push(`결론: ${r.conclusion}`);
  return lines;
}
