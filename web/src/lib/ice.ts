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
