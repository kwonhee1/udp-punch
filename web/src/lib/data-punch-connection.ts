// DataChannel로 Message를 주고받는 연결 (TcpConnection). 순서와 전달이 보장된다.

import type { TcpConnection } from "./connection";
import { Message } from "./message";
import type { Relay } from "./relay";
import { UdpPunchConnection } from "./udp-punch-connection";

/** 보내는 쪽 버퍼가 이 값을 넘으면 비워질 때까지 기다린다 */
const BUFFER_HIGH = 1024 * 1024;
/** 버퍼가 이 값 아래로 내려오면 'bufferedamountlow'가 온다 */
const BUFFER_LOW = 256 * 1024;

export class DataPunchConnection extends UdpPunchConnection implements TcpConnection {
  private dataChannel: RTCDataChannel | null = null;
  private handler: ((message: Message) => void) | null = null;
  /** handle로 함수를 등록하기 전에 도착한 메시지 */
  private backlog: Message[] = [];
  private resolveOpen: () => void = () => undefined;
  private readonly opened: Promise<void> = new Promise<void>((resolve) => {
    this.resolveOpen = resolve;
  });

  private constructor() {
    super();
    // 받는 쪽: 상대가 만든 채널이 도착하면 받는다 (거는 쪽은 직접 만들어서 이 이벤트가 오지 않는다)
    this.pc.ondatachannel = (e: RTCDataChannelEvent): void => this.attach(e.channel);
  }

  /** 펀칭을 끝내고 DataChannel이 열린 연결을 돌려준다. 실패하면 예외. */
  static async punch(relay: Relay, isCaller: boolean): Promise<DataPunchConnection> {
    const connection = new DataPunchConnection();
    await connection.establish(relay, isCaller, () => connection.opened);
    return connection;
  }

  protected beforeOffer(): void {
    this.attach(this.pc.createDataChannel("punch"));
  }

  protected afterRemote(): void {
    // 받는 쪽은 DataChannel에 할 일이 없다 (생성자에서 받을 준비를 했다)
  }

  async send(message: Message): Promise<void> {
    const ch = this.channelOrThrow();
    const data: string | ArrayBuffer = message.serialize();
    if (ch.bufferedAmount > BUFFER_HIGH) await this.waitDrain(ch);
    if (typeof data === "string") ch.send(data);
    else ch.send(data);
  }

  handle(handler: (message: Message) => void): void {
    this.handler = handler;
    for (const m of this.backlog.splice(0)) handler(m);
  }

  override isArrive(): boolean {
    return super.isArrive() && this.dataChannel?.readyState === "open";
  }

  override close(): void {
    this.dataChannel?.close();
    super.close();
  }

  private channelOrThrow(): RTCDataChannel {
    const ch = this.dataChannel;
    if (ch?.readyState !== "open") throw new Error("연결되지 않음");
    return ch;
  }

  /** 보내는 쪽 버퍼가 비워질 때까지 기다린다. 기다리는 동안 채널이 닫히면 예외. */
  private waitDrain(ch: RTCDataChannel): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        ch.removeEventListener("bufferedamountlow", onLow);
        ch.removeEventListener("close", onClose);
      };
      const onLow = (): void => {
        cleanup();
        resolve();
      };
      const onClose = (): void => {
        cleanup();
        reject(new Error("연결이 끊김"));
      };
      ch.addEventListener("bufferedamountlow", onLow);
      ch.addEventListener("close", onClose);
    });
  }

  private attach(ch: RTCDataChannel): void {
    this.dataChannel = ch;
    ch.binaryType = "arraybuffer";
    ch.bufferedAmountLowThreshold = BUFFER_LOW;
    ch.onopen = (): void => this.resolveOpen();
    if (ch.readyState === "open") this.resolveOpen();
    ch.onmessage = (e: MessageEvent): void => {
      let message: Message;
      try {
        message = Message.deserialize(e.data as string | ArrayBuffer);
      } catch {
        return; // 형식이 맞지 않는 메시지는 무시한다
      }
      if (this.handler) this.handler(message);
      else this.backlog.push(message);
    };
  }
}
