// 연결 종류별로 연결을 만드는 방법을 모아 둔다. 새 종류를 빼먹으면 컴파일 에러가 난다.

import type { ConnectionType, ConnectionTypes } from "./connection";
import { DataPunchConnection } from "./data-punch-connection";
import type { Relay } from "./relay";
import { VideoPunchConnection } from "./video-punch-connection";

type Creators = {
  [K in ConnectionType]: (relay: Relay, isCaller: boolean) => Promise<ConnectionTypes[K]>;
};

export class ConnectionFactory {
  /** 중계로 SDP를 주고받아 펀칭을 끝낸 연결을 만든다. isCaller는 내가 연결을 먼저 거는 쪽인지다. */
  static readonly creators: Creators = {
    tcp: (relay: Relay, isCaller: boolean) => DataPunchConnection.punch(relay, isCaller),
    udp: (relay: Relay, isCaller: boolean) => VideoPunchConnection.punch(relay, isCaller),
  };
}
