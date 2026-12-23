// UdpPunchConnection과 LocalConnection이 같이 쓰는 부분. offer/answer를 만들고, 중계로 SDP를 주고받고, 펀칭이 끝날 때까지 기다린다.
// 두 클래스는 상대에게 보내는 ICE 후보를 거르는 규칙(local)만 다르다.

import type { WebRtcConnection } from "./connection";
import { STUN_SERVERS, filterCandidates, isHostCandidate, waitGathering } from "./ice";
import type { Relay } from "./relay";

/** 이 시간 안에 연결이 완료되지 않으면 실패로 끝낸다 */
export const TIMEOUT_MS = 20_000;

export abstract class PunchBase implements WebRtcConnection {
  readonly pc: RTCPeerConnection;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * @param local true면 내부 주소(host 후보)까지 상대에게 보내고(같은 네트워크 방식),
   *              false면 host 후보를 빼고 공인 주소로만 펀칭한다.
   */
  protected constructor(readonly local: boolean) {
    this.pc = new RTCPeerConnection({ iceServers: STUN_SERVERS });
  }

  async run(relay: Relay, isCaller: boolean, afterRemote?: () => void): Promise<void> {
    const timeout = new Promise<never>((_, reject) => {
      this.timer = setTimeout(() => reject(new Error("시간 초과")), TIMEOUT_MS);
    });
    // 시간 초과가 먼저 끝나 이 Promise가 처리되지 않아도 오류로 보고되지 않게 한다
    timeout.catch(() => undefined);
    try {
      await Promise.race([this.exchange(relay, isCaller, afterRemote).then(() => this.connected()), timeout]);
    } catch (e) {
      this.close();
      throw e;
    } finally {
      this.clearTimer();
    }
  }

  isArrive(): boolean {
    return this.pc.connectionState === "connected";
  }

  close(): void {
    this.clearTimer();
    this.pc.close();
  }

  private async exchange(relay: Relay, isCaller: boolean, afterRemote?: () => void): Promise<void> {
    if (isCaller) {
      await relay.send({ type: "offer", sdp: await this.makeOffer(), local: this.local });
      const answer = await relay.receive();
      if (answer.type !== "answer") throw new Error("answer가 아닌 메시지를 받음");
      await this.pc.setRemoteDescription({ type: "answer", sdp: answer.sdp });
    } else {
      const offer = await relay.receive();
      if (offer.type !== "offer") throw new Error("offer가 아닌 메시지를 받음");
      await relay.send({ type: "answer", sdp: await this.makeAnswer(offer.sdp, afterRemote) });
    }
  }

  /** 거는 쪽: offer를 만들고 후보 수집이 끝난 SDP를 돌려준다. */
  private async makeOffer(): Promise<string> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await waitGathering(this.pc);
    return this.restrict(this.pc.localDescription?.sdp ?? "");
  }

  /** 받는 쪽: 상대의 offer를 적용하고 answer를 만들어 후보 수집이 끝난 SDP를 돌려준다. */
  private async makeAnswer(offerSdp: string, afterRemote?: () => void): Promise<string> {
    await this.pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
    afterRemote?.();
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await waitGathering(this.pc);
    return this.restrict(this.pc.localDescription?.sdp ?? "");
  }

  /** 상대에게 보낼 후보를 방식에 맞게 거른다. 보낼 후보가 하나도 없으면 예외. */
  private restrict(sdp: string): string {
    const { sdp: out, kept } = filterCandidates(sdp, (line) => this.local || !isHostCandidate(line));
    if (kept === 0) throw new Error(this.local ? "후보 없음" : "공인 주소 후보 없음 (STUN 응답 실패)");
    return out;
  }

  /** DTLS까지 연결되어 데이터와 영상을 주고받을 수 있을 때까지 기다린다 */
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

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
