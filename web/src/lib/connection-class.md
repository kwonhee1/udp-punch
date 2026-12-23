# connection.ts

## Connection (Interface)
상대 한 명과의 연결이 공통으로 지켜야 할 약속이다. WebRTC가 아닌 연결도 이것만 구현하면 된다.
구현체: PunchBase(UdpPunchConnection, LocalConnection)를 거친 WebRtcConnection 구현체

```ts
isArrive(): boolean
```
- 연결이 살아 있는지 알려 준다.

```ts
close(): void
```
- 연결을 닫고 리소스를 정리한다.

## WebRtcConnection (Interface)
Connection을 확장한다. WebRTC(RTCPeerConnection)로 맺는 연결이다.
DataPunchConnection, VideoPunchConnection이 이것을 가지고 그 위에 채널을 올린다.
구현체: UdpPunchConnection, LocalConnection

```ts
readonly pc: RTCPeerConnection
```
- 올라탄 쪽이 DataChannel, 영상 통로를 만들 때 쓴다. 채널은 run을 부르기 전에 만든다.

```ts
run(
  handshake: Handshake,
  afterRemote?: () => void
): Promise<void> // throws 시간 초과 | 연결 실패 | 중계가 닫힘 | 받은 offer가 없음
```
- 중계로 SDP를 주고받아 펀칭을 끝낸다. 받는 쪽은 handshake.offer로 받은 offer로 시작한다. afterRemote는 받는 쪽이 상대 offer를 적용한 직후에 한 번 불린다.

## ConnectionTypes (Interface)
연결 종류별로 상대와 맺어 둔 연결을 모은 것이다 (`tcp: DataPunchConnection`, `udp: VideoPunchConnection`). 새 종류는 여기에 한 줄을 추가한다.
ConnectionType은 이 인터페이스의 키(`"tcp" | "udp"`)이고, CONNECTION_TYPES는 런타임에서 쓰는 종류 목록이다.
