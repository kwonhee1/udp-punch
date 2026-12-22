// 상대와 주고받는 메시지 한 건.
// 아직 어디에도 연결하지 않았다 (rtc.ts의 Message 타입과 별개).

export type MessageType = "ping" | "pong" | "text" | "file";

export class Message {
  private constructor(
    readonly type: MessageType,
    /** ping·pong: 보낸 시각(number) / text: 문자열 / file: 바이너리 */
    readonly data: number | string | ArrayBuffer,
    /** ping·pong: 0 / text: 문자열 길이 / file: 바이트 수 */
    readonly size: number,
    /** file만 값이 있다. 나머지는 null */
    readonly mime: string | null,
  ) {}

  static ping(t: number): Message {
    return new Message("ping", t, 0, null);
  }

  static pong(t: number): Message {
    return new Message("pong", t, 0, null);
  }

  static text(data: string): Message {
    return new Message("text", data, data.length, null);
  }

  static file(data: ArrayBuffer, mime: string): Message {
    return new Message("file", data, data.byteLength, mime);
  }
}
