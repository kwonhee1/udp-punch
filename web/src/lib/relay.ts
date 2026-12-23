// 연결을 맺기 전에 SDP를 상대에게 건네는 통로. 펀칭이 끝나면 쓰지 않는다.

import { CONNECTION_TYPES, type ConnectionType } from "./connection";

export const MAX_SDP_LENGTH = 60000;
const MAX_ID_LENGTH = 64;

export interface RelayMessage {
  from: string;
  to: string;
  /** 연결 한 건의 id. offer와 그 answer는 같은 sid를 가진다. */
  sid: string;
  /** 이 연결이 tcp용인지 udp용인지 */
  connection: ConnectionType;
  type: "offer" | "answer";
  sdp: string;
  /** offer에만 붙는다. true면 같은 네트워크 방식(내부 주소 포함)으로 연결한다. 받는 쪽도 같은 방식을 골라야 한다. */
  local?: boolean;
}

export interface Relay {
  /** 상대에게 offer 또는 answer를 보낸다. from, to, sid, connection은 중계가 채운다. */
  send(message: Pick<RelayMessage, "type" | "sdp" | "local">): Promise<void>;
  /** 상대가 보낸 다음 메시지를 기다린다. 이미 도착한 것이 있으면 바로 돌려준다. */
  receive(): Promise<RelayMessage>;
}

const id = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 && v.length <= MAX_ID_LENGTH ? v : null;

/** 로비는 누구나 쓸 수 있으므로, 받은 값의 형태를 확인한다. */
export function toRelayMessage(p: unknown): RelayMessage | null {
  if (!p || typeof p !== "object") return null;
  const o = p as Record<string, unknown>;
  const from = id(o.from);
  const to = id(o.to);
  const sid = id(o.sid);
  const sdp = typeof o.sdp === "string" && o.sdp.length > 0 && o.sdp.length <= MAX_SDP_LENGTH ? o.sdp : null;
  const connection = CONNECTION_TYPES.find((t) => t === o.connection);
  if (!from || !to || !sid || !sdp || !connection) return null;
  if (o.type !== "offer" && o.type !== "answer") return null;
  return { from, to, sid, connection, type: o.type, sdp, local: o.local === true };
}
