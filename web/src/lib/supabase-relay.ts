// Supabase Realtime 채널로 SDP를 주고받는 Relay. 상대 한 명, 연결 한 건마다 하나씩 만든다.

import type { RealtimeChannel } from "@supabase/supabase-js";
import type { ConnectionType } from "./connection";
import { MAX_SDP_LENGTH, type Relay, type RelayMessage } from "./relay";

export const SIGNAL_EVENT = "signal";

interface Waiter {
  resolve: (m: RelayMessage) => void;
  reject: (e: Error) => void;
}

export class SupabaseRelay implements Relay {
  /** 거는 쪽이 answer를 받았는지. 동시에 연결을 눌렀을 때 누구의 offer를 살릴지 정하는 데 쓴다. */
  answered = false;
  private readonly queue: RelayMessage[] = [];
  private readonly waiters: Waiter[] = [];
  private closed = false;

  constructor(
    private readonly channel: RealtimeChannel,
    private readonly me: string,
    readonly peer: string,
    readonly connection: ConnectionType,
    readonly sid: string,
    readonly isCaller: boolean,
  ) {}

  async send(message: Pick<RelayMessage, "type" | "sdp" | "local">): Promise<void> {
    if (this.closed) throw new Error("중계가 닫힘");
    if (message.sdp.length > MAX_SDP_LENGTH) throw new Error("SDP가 너무 김");
    const full: RelayMessage = {
      from: this.me,
      to: this.peer,
      sid: this.sid,
      connection: this.connection,
      type: message.type,
      sdp: message.sdp,
      local: message.local === true,
    };
    const result: string = await this.channel.send({ type: "broadcast", event: SIGNAL_EVENT, payload: full });
    if (result !== "ok") throw new Error(`중계 전송 실패: ${result}`);
  }

  receive(): Promise<RelayMessage> {
    if (this.closed) return Promise.reject(new Error("중계가 닫힘"));
    const first: RelayMessage | undefined = this.queue.shift();
    if (first) return Promise.resolve(first);
    return new Promise<RelayMessage>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  /** 로비에서 이 연결로 온 메시지를 넘겨받는다 (PeerManager가 부른다) */
  deliver(message: RelayMessage): void {
    if (this.closed) return;
    if (message.type === "answer") this.answered = true;
    const waiter: Waiter | undefined = this.waiters.shift();
    if (waiter) waiter.resolve(message);
    else this.queue.push(message);
  }

  /** 기다리던 receive를 모두 실패시키고 더는 받지 않는다 */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const w of this.waiters.splice(0)) w.reject(new Error("중계가 닫힘"));
    this.queue.length = 0;
  }
}
