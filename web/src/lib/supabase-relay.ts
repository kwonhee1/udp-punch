// Supabase Realtime 채널로 SDP를 주고받는 Relay. PeerManager가 로비를 열 때 하나만 만든다.
// 받은 메시지를 쌓아 두지 않는다. offer는 PeerManager가 연결을 만들 때 바로 넘기고,
// answer는 기다리고 있던 거는 쪽 연결(waitAnswer)에게만 전달한다.

import type { RealtimeChannel } from "@supabase/supabase-js";
import { MAX_SDP_LENGTH, type Relay, type RelayMessage, type Route } from "./relay";

export const SIGNAL_EVENT = "signal";

interface Waiter {
  resolve: (m: RelayMessage) => void;
  reject: (e: Error) => void;
}

const keyOf = (route: Route): string => `${route.peer}|${route.connection}|${route.sid}`;

export class SupabaseRelay implements Relay {
  /** answer를 기다리는 중인 연결. 키는 상대|종류|sid */
  private readonly waiting = new Map<string, Waiter>();
  private closed = false;

  constructor(
    private readonly channel: RealtimeChannel,
    private readonly me: string,
  ) {}

  async send(route: Route, message: Pick<RelayMessage, "type" | "sdp" | "local">): Promise<void> {
    if (this.closed) throw new Error("중계가 닫힘");
    if (message.sdp.length > MAX_SDP_LENGTH) throw new Error("SDP가 너무 김");
    const full: RelayMessage = {
      from: this.me,
      to: route.peer,
      sid: route.sid,
      connection: route.connection,
      type: message.type,
      sdp: message.sdp,
      local: message.local === true,
    };
    const result: string = await this.channel.send({ type: "broadcast", event: SIGNAL_EVENT, payload: full });
    if (result !== "ok") throw new Error(`중계 전송 실패: ${result}`);
  }

  waitAnswer(route: Route): Promise<RelayMessage> {
    if (this.closed) return Promise.reject(new Error("중계가 닫힘"));
    const key: string = keyOf(route);
    this.waiting.get(key)?.reject(new Error("같은 연결을 다시 기다림"));
    return new Promise<RelayMessage>((resolve, reject) => {
      this.waiting.set(key, { resolve, reject });
    });
  }

  cancel(route: Route): void {
    const key: string = keyOf(route);
    const waiter: Waiter | undefined = this.waiting.get(key);
    this.waiting.delete(key);
    waiter?.reject(new Error("중계가 취소됨"));
  }

  /** 로비에서 받은 answer를 기다리던 연결에 넘긴다 (PeerManager가 부른다). 기다리는 연결이 없으면 false. */
  deliver(message: RelayMessage): boolean {
    if (this.closed || message.type !== "answer") return false;
    const key: string = keyOf({ peer: message.from, connection: message.connection, sid: message.sid });
    const waiter: Waiter | undefined = this.waiting.get(key);
    if (!waiter) return false;
    this.waiting.delete(key);
    waiter.resolve(message);
    return true;
  }

  /** 기다리던 연결을 모두 실패시키고 더는 받지 않는다 */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const waiter of this.waiting.values()) waiter.reject(new Error("중계가 닫힘"));
    this.waiting.clear();
  }
}
