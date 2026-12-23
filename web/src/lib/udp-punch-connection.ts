// 공인 주소 방식: host 후보(내부 주소)를 빼고 공인 주소로 UDP 홀 펀칭을 한다. LocalConnection의 형제.

import { PunchBase } from "./punch-base";

export class UdpPunchConnection extends PunchBase {
  constructor(log?: (message: string) => void) {
    super(false, log);
  }
}
