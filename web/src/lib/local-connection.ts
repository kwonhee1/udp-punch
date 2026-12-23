// 같은 네트워크 방식: host 후보(내부 주소)까지 상대에게 보내 같은 공유기 안에서 바로 연결한다. UdpPunchConnection의 형제.

import { PunchBase } from "./punch-base";

export class LocalConnection extends PunchBase {
  constructor(log?: (message: string) => void) {
    super(true, log);
  }
}
