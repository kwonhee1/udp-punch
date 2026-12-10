// 상대 한 명과의 연결이 지켜야 할 약속.
// 구현체: PunchConnection (공인 주소, 홀 펀칭) / LocalConnection (같은 네트워크, 내부 주소)
// PeerManager는 어느 구현체인지 몰라도 이 인터페이스로만 다룬다.

export type ConnectionEvent =
  | { type: "punching" }
  | { type: "ice-connected" }
  | { type: "disconnected" }
  | { type: "failed"; reason: string }
  | { type: "connected"; pair: string | null }
  | { type: "closed" }
  | { type: "rtt"; rtt: number }
  /** 상대가 보낸 파일을 다 받음. data는 파일 내용 */
  | { type: "file"; name: string; mime: string; data: Blob }
  /** 상대 화면이 시작(stream)되거나 끝남(null) */
  | { type: "remote-screen"; stream: MediaStream | null }
  /** 내 화면 공유가 끝남 (브라우저의 "공유 중지"를 눌렀을 때 포함) */
  | { type: "screen-stopped" };

export interface ConnectionOptions {
  isCaller: boolean;
  iceServers?: RTCIceServer[];
  log: (msg: string) => void;
  onEvent: (e: ConnectionEvent) => void;
}

export interface Connection {
  /** 거는 쪽: 상대에게 보낼 offer SDP */
  createOffer(): Promise<string>;
  /** 받는 쪽: offer를 받아 상대에게 보낼 answer SDP */
  createAnswer(offerSdp: string): Promise<string>;
  /** 거는 쪽: 상대의 answer 적용 */
  acceptAnswer(answerSdp: string): Promise<void>;
  /** 연결된 뒤 왕복 시간 측정 */
  ping(): void;
  /** 파일 하나를 메시지 하나로 보낸다. 최대 크기보다 크거나 연결 전이면 예외 */
  sendFile(file: File): Promise<void>;
  /** 한 번에 보낼 수 있는 최대 파일 크기 (바이트). 연결 전이면 null */
  maxFileSize(): number | null;
  /** 내 화면 공유 시작. 사용자 클릭 직후 호출해야 한다. 연결 전이거나 사용자가 취소하면 예외 */
  startScreenShare(): Promise<void>;
  /** 내 화면 공유 중지 */
  stopScreenShare(): void;
  close(): void;
}
