// 연결 종류별로 연결을 만드는 방법을 모아 둔다. 새 종류를 빼먹으면 컴파일 에러가 난다.

import type { ConnectionType, ConnectionTypes, WebRtcConnection } from "./connection";
import { DataPunchConnection } from "./data-punch-connection";
import { LocalConnection } from "./local-connection";
import type { Relay } from "./relay";
import { UdpPunchConnection } from "./udp-punch-connection";
import { VideoPunchConnection } from "./video-punch-connection";

type Creators = {
  [K in ConnectionType]: (relay: Relay, isCaller: boolean, local: boolean, log?: (message: string) => void) => Promise<ConnectionTypes[K]>;
};

/** local이 true면 같은 네트워크 방식(LocalConnection), false면 공인 주소 방식(UdpPunchConnection)으로 맺는다. */
const webRtcFor = (local: boolean, log?: (message: string) => void): WebRtcConnection =>
  local ? new LocalConnection(log) : new UdpPunchConnection(log);

export class ConnectionFactory {
  /**
   * 중계로 SDP를 주고받아 펀칭을 끝낸 연결을 만든다. isCaller는 내가 연결을 먼저 거는 쪽인지다.
   * local은 거는 쪽이 정하고 offer에 실려 가므로, 받는 쪽은 받은 offer의 값을 넘겨야 한다.
   * log를 주면 펀칭이 진행되는 과정(후보, 상태 변화, 후보 쌍별 확인 결과)을 한 줄씩 남긴다.
   */
  static readonly creators: Creators = {
    tcp: (relay, isCaller, local, log) => DataPunchConnection.punch(relay, isCaller, webRtcFor(local, log)),
    udp: (relay, isCaller, local, log) => VideoPunchConnection.punch(relay, isCaller, webRtcFor(local, log)),
  };
}
