// 영상 트랙으로 화면을 주고받는 연결 (udp).
// 펀칭된 연결(WebRtcConnection)을 가지고 그 위에 영상 통로를 올린다.
// publish는 미리 만들어 둔 영상 통로의 트랙을 바꿔 끼우고(재협상 없음), onStream은 상대 트랙이 흐르기 시작하거나 멈추면 알린다.

import type { WebRtcConnection } from "./connection";
import type { Relay } from "./relay";

export class VideoPunchConnection {
  private videoTransceiver: RTCRtpTransceiver | null = null;
  private handler: ((stream: MediaStream | null) => void) | null = null;
  /** onStream으로 함수를 등록하기 전에 일어난 마지막 변화 (null도 변화다) */
  private pending: { stream: MediaStream | null } | null = null;
  private remoteStream: MediaStream | null = null;

  private constructor(readonly connection: WebRtcConnection) {
    connection.pc.ontrack = (e: RTCTrackEvent): void => {
      if (e.track.kind === "video") this.watch(e.track);
    };
  }

  /** 펀칭을 끝내고 영상을 주고받을 수 있는 연결을 돌려준다. 실패하면 connection을 닫고 예외를 던진다. */
  static async punch(relay: Relay, isCaller: boolean, connection: WebRtcConnection): Promise<VideoPunchConnection> {
    const video = new VideoPunchConnection(connection);
    try {
      // 거는 쪽: offer를 만들기 전에 영상 통로를 만든다. 받는 쪽: 상대 offer를 적용한 직후에 그 통로를 찾아 쓴다.
      if (isCaller) video.videoTransceiver = connection.pc.addTransceiver("video", { direction: "sendrecv" });
      await connection.run(relay, isCaller, isCaller ? undefined : () => video.adopt());
    } catch (e) {
      connection.close();
      throw e;
    }
    return video;
  }

  async publish(stream: MediaStream): Promise<void> {
    const tx = this.transceiverOrThrow();
    const track: MediaStreamTrack | undefined = stream.getVideoTracks()[0];
    if (!track) throw new Error("영상 트랙이 없음");
    track.contentHint = "detail";
    await tx.sender.replaceTrack(track);
  }

  async unpublish(): Promise<void> {
    await this.transceiverOrThrow().sender.replaceTrack(null);
  }

  onStream(handler: (stream: MediaStream | null) => void): void {
    this.handler = handler;
    if (this.pending) {
      const { stream } = this.pending;
      this.pending = null;
      handler(stream);
    }
  }

  /** 상대 offer에서 만들어진 영상 통로는 받기 전용이라, 찾아서 보내기도 되게 바꾼다 (answer에 반영됨) */
  private adopt(): void {
    this.videoTransceiver = this.connection.pc.getTransceivers().find((t) => t.receiver.track.kind === "video") ?? null;
    if (this.videoTransceiver) this.videoTransceiver.direction = "sendrecv";
  }

  private transceiverOrThrow(): RTCRtpTransceiver {
    const tx = this.videoTransceiver;
    if (!tx || !this.connection.isArrive()) throw new Error("연결되지 않음");
    return tx;
  }

  /** 상대 영상이 흐르기 시작하면 stream을, 멈추면 null을 알린다 */
  private watch(track: MediaStreamTrack): void {
    this.remoteStream = new MediaStream([track]);
    track.onunmute = (): void => this.notify(this.remoteStream);
    track.onmute = (): void => this.notify(null);
  }

  private notify(stream: MediaStream | null): void {
    if (this.handler) this.handler(stream);
    else this.pending = { stream };
  }
}
