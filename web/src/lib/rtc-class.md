# rtc.ts

## RtcLink
두 연결 방식(PunchConnection, LocalConnection)이 같이 쓰는 WebRTC 부분이다.
RTCPeerConnection과 DataChannel 생성, 후보 수집 대기, ping/pong, 파일 송수신, 화면 공유(video 트랙), 선택된 후보 쌍 확인을 맡는다.
어떤 후보를 상대에게 보낼지는 정하지 않는다. 각 Connection 구현체가 정한다.

```ts
constructor(opts: ConnectionOptions)
```
- RTCPeerConnection 생성, ICE 상태 변화를 이벤트로 전달

```ts
offer(): Promise<string>
```
- DataChannel과 화면 공유용 video 트랜시버를 만들고, 후보 수집이 끝난 offer SDP(모든 후보 포함) 반환

```ts
answer(offerSdp: string): Promise<string>
```
- offer를 적용하고 video 트랜시버를 보내기도 되게 바꾼 뒤, 후보 수집이 끝난 answer SDP 반환

```ts
acceptAnswer(answerSdp: string): Promise<void>
```
- 상대의 answer 적용

```ts
ping(): void
```
- ping 메시지 전송 (pong이 오면 `rtt` 이벤트로 전달)

```ts
maxFileSize(): number | null
```
- DataChannel 메시지 하나로 보낼 수 있는 최대 크기

```ts
sendFile(file: File): Promise<void> // throws 연결되지 않음 | 최대 크기를 알 수 없음 | 파일이 너무 큼 | 연결이 끊김
```
- 파일 전송

```ts
startScreenShare(): Promise<void> // throws 연결되지 않음 | 연결이 끊김 | 사용자 취소
```
- 화면 캡처 트랙을 video 트랜시버에 끼워 공유 시작, 상대에게 알림 (재협상 없음, 사용자 클릭 직후 호출해야 함)

```ts
stopScreenShare(): void
```
- 내 화면 공유 중지, 상대에게 알림

```ts
close(): void
```
- 화면 공유를 멈추고 연결 종료

## 모듈 함수

```ts
waitGathering(pc: RTCPeerConnection): Promise<void>
```
- ICE 후보 수집이 끝날 때까지 대기 (최대 5초)

```ts
filterCandidates(
  sdp: string,
  keep: (candidateLine: string) => boolean
): { sdp: string; removed: number; kept: number }
```
- SDP 후보 줄 중 keep이 false인 줄 제거

```ts
isHostCandidate(line: string): boolean
```
- host 후보 줄인지 판단

```ts
probePublicIp(iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS): Promise<string | null>
```
- STUN으로 내 공인 IP 확인, 실패하면 null
