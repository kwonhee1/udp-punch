# peer-manager.ts

## PeerManager
로비(접속 기기 목록)와 상대별 연결을 관리한다.
상대 공인 IP가 내 것과 같으면 LocalConnection, 다르면 PunchConnection을 만들어 연결한다.
파일 보내기와 화면 공유도 상대별 Connection에 전달한다.
React에 의존하지 않고, 화면에는 subscribe / getSnapshot으로 상태만 넘긴다.

```ts
constructor(config: PeerManagerConfig)
```
- 내 정보(id, 이름, 기기) 생성

```ts
start(): void
```
- 로비 접속, 내 공인 IP 확인 후 presence에 등록

```ts
stop(): void
```
- 모든 세션 종료, 로비 해제

```ts
connect(peerId: string): void
```
- 상대에게 연결 시도 (offer 전송)

```ts
ping(peerId: string): void
```
- 연결된 상대와 왕복 시간 측정

```ts
sendFile(peerId: string, file: File): void
```
- 연결된 상대에게 파일 전송 (실패는 예외가 아니라 로그와 화면 상태로 남김)

```ts
startScreenShare(peerId: string): void
```
- 연결된 상대에게 내 화면 공유 시작 (버튼 클릭 핸들러 안에서 바로 호출해야 함, 실패는 화면 상태로 남김)

```ts
stopScreenShare(peerId: string): void
```
- 내 화면 공유 중지

```ts
isSameNetwork(peer: PeerInfo): boolean
```
- 상대와 내 공인 IP가 같은지 판단

```ts
subscribe(fn: () => void): () => void
```
- 상태 변경 구독, 해제 함수 반환

```ts
getSnapshot(): Snapshot
```
- 화면에 보여 줄 현재 상태
