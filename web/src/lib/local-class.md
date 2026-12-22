# local.ts

## LocalConnection (implements Connection)
같은 네트워크 방식으로 연결한다.
host 후보(내부 주소)를 지우지 않고 모든 후보를 보내, 같은 공유기 아래 기기끼리 공유기를 거치지 않고 host ↔ host로 연결한다.
WebRTC 동작 자체는 RtcLink에 맡긴다.

```ts
constructor(opts: ConnectionOptions)
```
- RtcLink 생성

```ts
createOffer(): Promise<string> // throws 후보 없음
```
- 모든 후보를 담은 offer SDP 생성

```ts
createAnswer(offerSdp: string): Promise<string> // throws 후보 없음
```
- 모든 후보를 담은 answer SDP 생성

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
