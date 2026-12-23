// WebRTC(ICE) 보조 함수. STUN 서버 목록, 후보 수집 대기, 내 공인 IP 확인.

export const STUN_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

const GATHER_TIMEOUT_MS = 5000;

/** ICE 후보 수집이 끝날 때까지 기다린다 (최대 GATHER_TIMEOUT_MS). trickle ICE는 쓰지 않는다. */
export function waitGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = (): void => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer: ReturnType<typeof setTimeout> = setTimeout(done, GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", onChange);
  });
}

/** STUN에 한 번 물어봐 내 공인 IP를 얻는다 (IPv4 우선). 실패하면 null. */
export async function probePublicIp(iceServers: RTCIceServer[] = STUN_SERVERS): Promise<string | null> {
  const pc = new RTCPeerConnection({ iceServers });
  const ips = new Set<string>();
  pc.onicecandidate = (e: RTCPeerConnectionIceEvent): void => {
    if (e.candidate?.type === "srflx" && e.candidate.address) ips.add(e.candidate.address);
  };
  try {
    pc.createDataChannel("probe");
    await pc.setLocalDescription(await pc.createOffer());
    await waitGathering(pc);
  } finally {
    pc.close();
  }
  const list: string[] = [...ips];
  return list.find((ip) => !ip.includes(":")) ?? list[0] ?? null;
}

/** SDP 후보 줄 중 keep이 false인 줄을 지우고, 지운 수·남은 수를 센다. */
export function filterCandidates(sdp: string, keep: (candidateLine: string) => boolean): { sdp: string; removed: number; kept: number } {
  let removed = 0;
  let kept = 0;
  const lines: string[] = sdp.split("\r\n").filter((line) => {
    if (!line.startsWith("a=candidate:")) return true;
    if (!keep(line)) {
      removed++;
      return false;
    }
    kept++;
    return true;
  });
  return { sdp: lines.join("\r\n"), removed, kept };
}

export const isHostCandidate = (line: string): boolean => / typ host( |$)/.test(line);

/** SDP 안의 후보 줄을 종류별로 세어 "host 1, srflx 2" 형태로 알려 준다. srflx(공인 주소)는 주소까지 적는다. */
export function describeSdpCandidates(sdp: string): string {
  const counts: Record<string, number> = {};
  const srflx: string[] = [];
  for (const line of sdp.split("\r\n")) {
    const m = /^a=candidate:\S+ \d+ (\S+) \d+ (\S+) (\d+) typ (\S+)/.exec(line);
    if (!m) continue;
    const [, proto, address, port, type] = m;
    counts[type] = (counts[type] ?? 0) + 1;
    if (type === "srflx" || type === "relay") srflx.push(`${type} ${address}:${port}/${proto}`);
  }
  const summary = Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(", ") || "없음";
  return srflx.length > 0 ? `${summary} (${srflx.join(", ")})` : summary;
}

/** 후보 쌍별 연결 확인 결과를 줄 단위로 돌려준다. 확인 패킷을 보냈는지, 응답이 왔는지, 상대의 확인이 왔는지가 핵심이다. */
export async function describePairs(pc: RTCPeerConnection): Promise<string[]> {
  const stats = await pc.getStats();
  const cand = (id: string | undefined): string => {
    const c = id ? (stats.get(id) as Record<string, unknown> | undefined) : undefined;
    if (!c) return "?";
    return `${String(c.candidateType)} ${String(c.address ?? c.ip ?? "")}:${String(c.port)}/${String(c.protocol)}`;
  };
  const lines: string[] = [];
  stats.forEach((s) => {
    if (s.type !== "candidate-pair") return;
    const p = s as RTCIceCandidatePairStats;
    lines.push(
      `${p.state}${p.nominated ? "*" : ""} 보냄 ${p.requestsSent ?? 0} / 응답 ${p.responsesReceived ?? 0} / 상대 확인 ${p.requestsReceived ?? 0}: ${cand(p.localCandidateId)} ↔ ${cand(p.remoteCandidateId)}`,
    );
  });
  return lines;
}

/** 연결 전체의 상태를 한 줄로 만든다: ICE 상태, DTLS 상태, 주고받은 바이트 (ICE가 막혔는지 DTLS가 막혔는지 가린다) */
export async function describeTransport(pc: RTCPeerConnection): Promise<string> {
  const stats: RTCStatsReport = await pc.getStats();
  const parts: string[] = [];
  stats.forEach((s) => {
    if (s.type !== "transport") return;
    const t = s as RTCTransportStats & { iceState?: string };
    parts.push(`ICE ${t.iceState ?? "?"}, DTLS ${t.dtlsState ?? "?"}, 보낸 ${t.bytesSent ?? 0}B, 받은 ${t.bytesReceived ?? 0}B`);
  });
  return parts.length > 0 ? parts.join(" | ") : "transport 통계 없음";
}
