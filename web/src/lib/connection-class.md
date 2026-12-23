# connection.ts

## Connection (Interface)
상대 한 명과의 연결이 지켜야 할 약속이다. 어떤 방식(DataChannel, 영상 등)인지는 구현체가 정한다.
PeerManager는 구현체를 모르고 이 인터페이스로만 연결을 다룬다.
구현체: DataPunchConnection, VideoPunchConnection

```ts
send(message: T): Promise<void> // throws 연결되지 않음 | 연결이 끊김
```
- 메시지 하나를 보낸다. 보내는 쪽 버퍼가 차 있으면 여유가 생길 때까지 기다린다.

```ts
handle(handler: (message: T) => void): void
```
- 받은 메시지를 처리할 함수를 등록한다. 등록하기 전에 도착한 메시지는 등록할 때 한꺼번에 넘긴다.

```ts
isArrive(): boolean
```
- 연결이 살아 있는지 알려 준다.

```ts
close(): void
```
- 연결을 닫고 리소스를 정리한다.

## TcpConnection (Interface)
순서와 전달이 보장되는 연결이다 (DataChannel). Connection의 함수를 그대로 쓴다.
구현체: DataPunchConnection

## UdpConnection (Interface)
순서와 전달을 보장하지 않는 실시간 연결이다 (영상). Connection의 함수를 그대로 쓴다.
구현체: VideoPunchConnection

## ConnectionTypes (Interface)
연결 종류별 인터페이스를 모아 둔 것이다 (`tcp`, `udp`). 새 종류는 여기에 한 줄을 추가한다.
ConnectionType은 이 인터페이스의 키(`"tcp" | "udp"`)이고, CONNECTION_TYPES는 런타임에서 쓰는 종류 목록이다.
