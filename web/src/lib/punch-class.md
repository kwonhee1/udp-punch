# punch.ts

## PunchConnection (implements Connection)
공인 주소 방식으로 연결한다.
host 후보(내부 주소)를 지우고 STUN으로 얻은 바깥 주소(srflx)만 보내 서로 다른 네트워크끼리 UDP 홀 펀칭으로 연결한다.
WebRTC 동작 자체는 RtcLink에 맡긴다.

```ts
constructor(opts: ConnectionOptions)
```
- RtcLink 생성

```ts
createOffer(): Promise<string> // throws 공인 주소 후보 없음
```
- host 후보를 뺀 offer SDP 생성

```ts
createAnswer(offerSdp: string): Promise<string> // throws 공인 주소 후보 없음
```
- host 후보를 뺀 answer SDP 생성

```ts
acceptAnswer(answerSdp: string): Promise<void>
```
- 상대의 answer 적용

```ts
ping(): void
```
- 왕복 시간 측정 요청

```ts
sendFile(file: File): Promise<void> // throws 최대 크기 초과 | 연결 전
```
- 파일 전송

```ts
maxFileSize(): number | null
```
- 한 번에 보낼 수 있는 최대 파일 크기

```ts
startScreenShare(): Promise<void> // throws 연결되지 않음 | 연결이 끊김 | 사용자 취소
```
- 내 화면 공유 시작

```ts
stopScreenShare(): void
```
- 내 화면 공유 중지

```ts
close(): void
```
- 연결 종료
