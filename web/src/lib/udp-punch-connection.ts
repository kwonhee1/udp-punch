// UDP 홀 펀칭을 담당하는 추상 클래스. offer/answer를 만들고, 중계로 SDP를 주고받고, 펀칭이 끝날 때까지 기다린다.
// 연결 위에서 무엇을 주고받는지(DataChannel인지 영상인지)는 하위 클래스가 정한다.

import { STUN_SERVERS, waitGathering } from "./ice";
import type { Relay } from "./relay";

/** 이 시간 안에 연결이 완료되지 않으면 실패로 끝낸다 */
export const TIMEOUT_MS = 20_000;

export abstract class UdpPunchConnection {
  protected readonly pc: RTCPeerConnection;
  private timer: ReturnType<typeof setTimeout> | null = null;

  protected constructor() {
    this.pc = new RTCPeerConnection({ iceServers: STUN_SERVERS });
  }

  /** offer를 만들기 직전에 부른다. 하위 클래스가 자기 채널(DataChannel, 영상 통로)을 pc에 만든다. */
  protected abstract beforeOffer(): void;

  /** 받은 offer를 적용한 직후, answer를 만들기 직전에 부른다. */
  protected abstract afterRemote(): void;

  /** 거는 쪽: offer를 만들고 후보 수집이 끝난 SDP를 돌려준다. */
  async makeOffer(): Promise<string> {
    this.beforeOffer();
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await waitGathering(this.pc);
    return this.pc.localDescription?.sdp ?? "";
  }

  /** 거는 쪽: 상대의 answer를 적용한다. */
  async acceptAnswer(answerSdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
  }

  /** 받는 쪽: 상대의 offer를 적용하고 answer를 만들어 후보 수집이 끝난 SDP를 돌려준다. */
  async makeAnswer(offerSdp: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
    this.afterRemote();
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await waitGathering(this.pc);
    return this.pc.localDescription?.sdp ?? "";
  }

  isArrive(): boolean {
    return this.pc.connectionState === "connected";
  }

  close(): void {
    this.clearTimer();
    this.pc.close();
  }

  /**
   * 중계로 SDP를 주고받아 펀칭을 끝낸다. 실패하거나 TIMEOUT_MS가 지나면 연결을 닫고 예외를 던진다.
   * ready는 하위 클래스가 정하는 "쓸 수 있는 상태가 되었는지"를 기다리는 함수다.
   */
  protected async establish(relay: Relay, isCaller: boolean, ready: () => Promise<void>): Promise<void> {
    const timeout = new Promise<never>((_, reject) => {
      this.timer = setTimeout(() => reject(new Error("시간 초과")), TIMEOUT_MS);
    });
    // 시간 초과가 먼저 끝나 이 Promise가 처리되지 않아도 오류로 보고되지 않게 한다
    timeout.catch(() => undefined);
    try {
      await Promise.race([this.exchange(relay, isCaller).then(ready), timeout]);
    } catch (e) {
      this.close();
      throw e;
    } finally {
      this.clearTimer();
    }
  }

  private async exchange(relay: Relay, isCaller: boolean): Promise<void> {
    if (isCaller) {
      await relay.send({ type: "offer", sdp: await this.makeOffer() });
      const answer = await relay.receive();
      if (answer.type !== "answer") throw new Error("answer가 아닌 메시지를 받음");
      await this.acceptAnswer(answer.sdp);
    } else {
      const offer = await relay.receive();
      if (offer.type !== "offer") throw new Error("offer가 아닌 메시지를 받음");
      await relay.send({ type: "answer", sdp: await this.makeAnswer(offer.sdp) });
    }
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
