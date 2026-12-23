# peer-manager.ts

## PeerManager
로비(접속 기기 목록)와 상대별 연결을 관리한다.
상대를 누르면 중계로 SDP를 주고받아 펀칭을 끝낸 연결을 만들고, 상대별로 보관하며 주기적으로 살아 있는지 확인한다.
일시적으로 끊긴(disconnected) 연결은 30초 동안 복구를 기다리고, failed 또는 closed이거나 그 시간이 지나면 끊긴 것으로 정리한다.
화면에는 subscribe / getSnapshot으로 상태만 넘긴다. React에 의존하지 않는다.

```ts
start(): void
```
- 로비에 접속하고 중계(Relay)를 하나 만들어 소유한다. 내 공인 IP 확인 후 presence에 등록하고, 상대가 보낸 offer/answer를 받아 offer는 연결을 맺는 쪽으로, answer는 기다리는 거는 쪽 연결로 넘긴다.

```ts
stop(): void
```
- 로비 접속을 끊고 열려 있는 연결, 중계, 공유 중인 화면, 받은 파일 주소를 모두 정리한다.

```ts
connect(peerId: string): void
```
- 상대에게 tcp 연결을 건다. 결과는 상대별 상태(PeerView)에 남는다.

```ts
isSameNetwork(peer: PeerInfo): boolean
```
- 상대의 공인 IP가 내 것과 같은지 알려 준다. 같으면 같은 네트워크 방식으로 연결한다.

```ts
get<K extends ConnectionType>(peerId: string, type: K): ConnectionTypes[K] | undefined
```
- 상대와 맺어 둔 연결을 종류별로 꺼낸다. 없으면 undefined.

```ts
ping(peerId: string): void
```
- 연결된 상대에게 ping을 보내고, pong이 오면 왕복 시간을 상태에 남긴다.

```ts
sendFile(peerId: string, file: File): void
```
- 연결된 상대에게 파일 하나를 보낸다. 큰 파일은 조각으로 나누어 보내고 진행률을 상태에 남긴다.

```ts
startScreenShare(peerId: string): void
```
- 상대에게 내 화면을 공유한다. 영상 연결이 없으면 맺는다. 버튼 클릭 핸들러 안에서 바로 불러야 한다.

```ts
stopScreenShare(peerId: string): void
```
- 화면 공유를 멈추고 상대에게 알린다.

```ts
subscribe(fn: () => void): () => void
```
- 상태가 바뀔 때마다 fn을 부른다. 반환값은 구독 해제 함수다.

```ts
getSnapshot(): Snapshot
```
- 화면에 그릴 현재 상태(내 정보, 로비, 접속 기기, 상대별 상태, 받은 파일, 로그)를 돌려준다.
