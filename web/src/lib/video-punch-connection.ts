// 영상 트랙으로 화면을 주고받는 연결 (UdpConnection).
// 보낼 때는 미리 만들어 둔 영상 통로의 트랙을 바꿔 끼우고(재협상 없음), 받을 때는 상대 트랙이 흐르기 시작하면 알린다.

import type { UdpConnection } from "./connection";
import { Message } from "./message";
import type { Relay } from "./relay";
import { UdpPunchConnection } from "./udp-punch-connection";

export class VideoPunchConnection extends UdpPunchConnection implements UdpConnection {
  private videoTransceiver: RTCRtpTransceiver | null = null;
  private handler: ((message: Message) => void) | null = null;
  private pending: Message | null = null;
  private remoteStream: MediaStream | null = null;

  private constructor() {
    super();
    this.pc.ontrack = (e: RTCTrackEvent): void => {
      if (e.track.kind === "video") this.watch(e.track);
    };
  }

  /** 펀칭을 끝내고 DTLS 연결까지 완료된 연결을 돌려준다. 실패하면 예외. */
  static async punch(relay: Relay, isCaller: boolean): Promise<VideoPunchConnection> {
    const connection = new VideoPunchConnection();
    await connection.establish(relay, isCaller, () => connection.connected());
    return connection;
  }

  protected beforeOffer(): void {
    this.videoTransceiver = this.pc.addTransceiver("video", { direction: "sendrecv" });
  }

  protected afterRemote(): void {
    // 상대 offer에서 만들어진 영상 통로는 받기 전용이라, 보내기도 되게 바꾼다 (answer에 반영됨)
    this.videoTransceiver = this.pc.getTransceivers().find((t) => t.receiver.track.kind === "video") ?? null;
    if (this.videoTransceiver) this.videoTransceiver.direction = "sendrecv";
  }

  /** stream이 있으면 그 화면을 보내고, video(null)이면 보내기를 멈춘다. */
  async send(message: Message): Promise<void> {
    const tx = this.videoTransceiver;
    if (!tx || !this.isArrive()) throw new Error("연결되지 않음");
    if (message.type !== "video") throw new Error("영상 연결은 video 메시지만 보낼 수 있음");
    if (message.data === null) {
      await tx.sender.replaceTrack(null);
      return;
    }
    if (!(message.data instanceof MediaStream)) throw new Error("영상 스트림이 아님");
    const track: MediaStreamTrack | undefined = message.data.getVideoTracks()[0];
    if (!track) throw new Error("영상 트랙이 없음");
    track.contentHint = "detail";
    await tx.sender.replaceTrack(track);
  }

  handle(handler: (message: Message) => void): void {
    this.handler = handler;
    if (this.pending) {
      handler(this.pending);
      this.pending = null;
    }
  }

  override close(): void {
    this.handler = null;
    super.close();
  }

  /** 상대 영상이 흐르기 시작하면 stream을, 멈추면 null을 알린다 */
  private watch(track: MediaStreamTrack): void {
    const stream = new MediaStream([track]);
    this.remoteStream = stream;
    track.onunmute = (): void => this.notify(Message.video(this.remoteStream));
    track.onmute = (): void => this.notify(Message.video(null));
  }

  private notify(message: Message): void {
    if (this.handler) this.handler(message);
    else this.pending = message;
  }

  /** DTLS까지 연결되어 영상을 주고받을 수 있을 때까지 기다린다 */
  private connected(): Promise<void> {
    if (this.pc.connectionState === "connected") return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const onChange = (): void => {
        const s: RTCPeerConnectionState = this.pc.connectionState;
        if (s === "connected") {
          this.pc.removeEventListener("connectionstatechange", onChange);
          resolve();
        } else if (s === "failed" || s === "closed") {
          this.pc.removeEventListener("connectionstatechange", onChange);
          reject(new Error("연결 실패"));
        }
      };
      this.pc.addEventListener("connectionstatechange", onChange);
    });
  }
}
