# connection.ts

## Connection (Interface)
상대 한 명과의 연결이 지켜야 할 약속이다.
PeerManager는 구현체를 모르고 이 인터페이스로만 연결을 다룬다.
구현체: PunchConnection, LocalConnection

```ts
createOffer(): Promise<string>
```
- 거는 쪽이 상대에게 보낼 offer SDP 생성

```ts
createAnswer(offerSdp: string): Promise<string>
```
- 받는 쪽이 offer를 받아 보낼 answer SDP 생성

```ts
acceptAnswer(answerSdp: string): Promise<void>
```
- 거는 쪽이 상대의 answer 적용

```ts
ping(): void
```
- 왕복 시간 측정 요청 (결과는 `rtt` 이벤트로 전달)

```ts
sendFile(file: File): Promise<void> // throws 최대 크기 초과 | 연결 전
```
- 파일 하나를 메시지 하나로 전송

```ts
maxFileSize(): number | null
```
- 한 번에 보낼 수 있는 최대 파일 크기(바이트), 연결 전이면 null

```ts
startScreenShare(): Promise<void> // throws 연결되지 않음 | 연결이 끊김 | 사용자 취소
```
- 내 화면 공유 시작 (사용자 클릭 직후 호출해야 함, 연결 전이거나 사용자가 취소하면 예외)

```ts
stopScreenShare(): void
```
- 내 화면 공유 중지

```ts
close(): void
```
- 연결 종료
