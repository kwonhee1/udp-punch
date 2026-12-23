// 상대 한 명과의 연결이 지켜야 할 약속.
// Connection은 살아 있는지 확인과 닫기뿐이고, WebRTC로 맺는 연결은 WebRtcConnection이 더 약속한다.
// 연결 위에서 무엇을 주고받는지는 DataPunchConnection(메시지), VideoPunchConnection(영상)이 정한다.

import type { DataPunchConnection } from "./data-punch-connection";
import type { Relay, Route } from "./relay";
import type { VideoPunchConnection } from "./video-punch-connection";

export interface Connection {
  /** 살아 있는지 */
  isArrive(): boolean;
  /** 연결을 닫고 리소스를 정리한다 */
  close(): void;
}

/** 연결을 맺는 데 필요한 것: 중계, 이 연결을 가리키는 값, 내가 거는 쪽인지, (받는 쪽이면) 상대가 보낸 offer */
export interface Handshake {
  relay: Relay;
  route: Route;
  isCaller: boolean;
  /** 받는 쪽만. 상대가 보낸 offer의 SDP */
  offer?: string;
}

/** WebRTC(RTCPeerConnection)로 맺는 연결. DataPunchConnection, VideoPunchConnection이 이 위에 올라탄다. */
export interface WebRtcConnection extends Connection {
  readonly pc: RTCPeerConnection;
  /**
   * 중계로 SDP를 주고받아 펀칭을 끝낸다. 받는 쪽은 handshake.offer로 받은 offer로 시작한다. 올라탄 쪽이 필요한 채널(DataChannel, 영상 통로)은 run을 부르기 전에 pc에 만들어 둔다.
   * afterRemote는 상대 offer를 적용한 직후, answer를 만들기 직전에 한 번 불린다 (받는 쪽만).
   * 실패하거나 시간이 지나면 연결을 닫고 예외를 던진다.
   */
  run(handshake: Handshake, afterRemote?: () => void): Promise<void>;
}

/** 연결 종류별로 상대와 맺어 둔 연결. 새 종류는 여기에 한 줄을 추가한다. */
export interface ConnectionTypes {
  tcp: DataPunchConnection;
  udp: VideoPunchConnection;
}

export type ConnectionType = keyof ConnectionTypes;

/** 종류가 빠지면 컴파일 에러가 난다 */
const TYPE_FLAGS: Record<ConnectionType, true> = { tcp: true, udp: true };

/** 런타임에서 쓰는 종류 목록 (상대가 보낸 값 검사용) */
export const CONNECTION_TYPES: readonly ConnectionType[] = Object.keys(TYPE_FLAGS) as ConnectionType[];
