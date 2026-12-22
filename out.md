# 연결 구조 설계 (새로 짜는 중)

기존 코드 구조와 별개로 새로 짜는 설계안이다.
함수는 직접 정한 것만 적고, 나머지는 비워 둔다.

## 클래스 다이어그램

```mermaid
classDiagram
    class Message {
        +type: MessageType
        +data: number | string | ArrayBuffer
        +size: number
        +mime: string | null
        +chunk: ChunkInfo | null
        +serialize() string | ArrayBuffer
        +deserialize(data: string | ArrayBuffer)$ Message
    }

    class ChunkInfo {
        +id: string
        +index: number
        +total: number
    }

    class Connection~T~ {
        <<interface>>
        T extends Message
        +send(message: T) void
        +handle(handler: function) void
        +isArrive() boolean
        +close() void
    }

    class TcpConnection {
        <<interface>>
    }

    class UdpConnection {
        <<interface>>
    }

    class UdpPunchConnection {
        UDP 홀 펀칭을 끝낸 연결
        -pc: RTCPeerConnection
        +dataChannel: RTCDataChannel | null
        +videoTransceiver: RTCRtpTransceiver | null
        +punch(relay: Relay, isCaller: boolean, types: ConnectionType[], offer: string)$ Promise~UdpPunchConnection~
        +isArrive() boolean
        +close() void
    }

    class DataPunchConnection {
        +DataPunchConnection(link: UdpPunchConnection)
    }

    class VideoPunchConnection {
        +VideoPunchConnection(link: UdpPunchConnection)
    }

    class RelayMessage {
        +type: offer or answer
        +sdp: string
    }

    class Relay {
        <<interface>>
        +send(message: RelayMessage) void
        +receive() Promise~RelayMessage~
    }

    class MessageTransfer {
        +MessageTransfer(connection: TcpConnection)
        +send(message: Message, onProgress: function) Promise~void~
        +cancel(message: Message) void
        +handle(handler: function) void
    }

    Message --> ChunkInfo : has
    Connection <|-- TcpConnection
    Connection <|-- UdpConnection
    Connection ..> Message : T
    TcpConnection <|.. DataPunchConnection : implements
    UdpConnection <|.. VideoPunchConnection : implements
    DataPunchConnection --> UdpPunchConnection : wraps
    VideoPunchConnection --> UdpPunchConnection : wraps
    UdpPunchConnection --> Relay : SDP 교환
    Relay ..> RelayMessage : 주고받음
    MessageTransfer --> TcpConnection : has
    MessageTransfer ..> Message : 나누고 합침
```

## 역할 정리

| 구분 | 이름 | 하는 일 |
|---|---|---|
| 클래스 | `Message` | 주고받는 메시지. 종류, 내용, 크기, (파일이면) mime, 조각 정보를 가진다. DataChannel로 보낼 수 있게 `serialize`/`deserialize` 제공 |
| 클래스 | `ChunkInfo` | 조각 정보. 어느 전송의 조각인지(`id`), 몇 번째인지(`index`), 전체 몇 개인지(`total`). 조각이 아닌 메시지는 `Message.chunk`가 null |
| 인터페이스 | `Connection<T extends Message>` | `send`, `handle`, `isArrive`, `close` 약속 |
| 인터페이스 | `TcpConnection` | `Connection`을 상속. TCP 성격 |
| 인터페이스 | `UdpConnection` | `Connection`을 상속. UDP 성격 |
| 클래스 | `UdpPunchConnection` | 중계로 SDP를 주고받고 UDP 홀 펀칭을 끝낸 연결 하나. 펀칭이 끝난 뒤에 돌려준다. tcp인지 video인지는 모른다 |
| 구현체 | `DataPunchConnection` | `UdpPunchConnection`을 감싸서 DataChannel로 `TcpConnection`을 구현 |
| 구현체 | `VideoPunchConnection` | `UdpPunchConnection`을 감싸서 video 트랜시버로 `UdpConnection`을 구현 |
| 클래스 | `RelayMessage` | 중계로 주고받는 메시지. 종류는 `offer`, `answer` |
| 인터페이스 | `Relay` | 중계 서버(Supabase)를 통해 `RelayMessage`를 주고받는 통로. 상대 한 명에 묶여 있다. 구현은 연결 밖의 코드가 맡는다 |
| 클래스 | `MessageTransfer` | `TcpConnection` 위에서 큰 Message(파일, 긴 text 등 종류와 관계없이)를 조각으로 나눠 보내고, 받은 조각을 합쳐 완성된 Message로 넘긴다. 진행률과 취소를 제공 |

## 함수

### Message

```ts
serialize(): string | ArrayBuffer
```
- DataChannel로 보낼 수 있는 형태로 변환

```ts
static deserialize(data: string | ArrayBuffer): Message
```
- 받은 데이터를 Message로 복원

### UdpPunchConnection

내부 변수

```ts
private readonly pc: RTCPeerConnection
readonly dataChannel: RTCDataChannel | null
readonly videoTransceiver: RTCRtpTransceiver | null
```
- `pc`: 이 연결의 `RTCPeerConnection`
- `dataChannel`: `types`에 `tcp`가 있을 때만 있다. `DataPunchConnection`이 가져다 쓴다.
- `videoTransceiver`: `types`에 `udp`가 있을 때만 있다. `VideoPunchConnection`이 가져다 쓴다.

내부 상수

```ts
STUN_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }]
TIMEOUT_MS: number = 20000
```
- STUN 서버 주소와 제한 시간은 밖에서 받지 않고 클래스 안에 둔다.

```ts
static punch(
  relay: Relay,
  isCaller: boolean,
  types: ConnectionType[],
  offer: string | null
): Promise<UdpPunchConnection> // throws 시간 초과 | 펀칭 실패 | 중계 실패
```
- 중계로 SDP를 주고받고 펀칭을 끝낸 뒤, 연결이 완료된 `UdpPunchConnection`을 돌려준다.
- `types`: 이 연결에 실을 종류(`tcp`, `udp`). offer를 만들기 전에 정해져 있어야 해서 여기서 받는다.
- `isCaller`가 true면 offer를 만들어 보내고 answer를 받는다. false면 받은 offer를 등록하고 answer를 만들어 보낸다.
- `offer`: 받는 쪽만 쓴다. 이미 도착한 상대의 offer. 거는 쪽은 null이다.

```ts
isArrive(): boolean
```
- 연결이 살아 있는지

```ts
close(): void
```
- 연결 종료

### DataPunchConnection, VideoPunchConnection

```ts
constructor(link: UdpPunchConnection)
```
- 펀칭이 끝난 연결 위에서 각자의 방식으로 `send`, `handle`을 구현한다.

### Relay

```ts
send(message: RelayMessage): void
```
- 상대에게 메시지를 보낸다. 상대 id와 이번 연결 id(`sid`)는 `Relay`가 알고 붙인다.

```ts
receive(): Promise<RelayMessage>
```
- 상대의 메시지가 도착하면 돌려준다.

### MessageTransfer

```ts
constructor(connection: TcpConnection)
```
- 이 연결 위에서 메시지를 나누고 합친다.

```ts
send(
  message: Message,
  onProgress: (sent: number, total: number) => void
): Promise<void> // throws 연결 끊김 | 취소됨
```
- 메시지가 크면 조각으로 나눠 순서대로 보내고, 조각을 보낼 때마다 진행률을 알린다.
- 작은 메시지는 나누지 않고 그대로 보낸다.

```ts
cancel(message: Message): void
```
- 보내는 중인 메시지의 전송을 취소

```ts
handle(handler: function): void
```
- 받은 조각을 모아 다 모이면 완성된 Message를 handler로 넘긴다.

## 연결 생성

펀칭이 끝난 연결을 받고, 그 위에 필요한 종류의 wrapper를 올린다.

```ts
// 거는 쪽 (사용자가 연결하기를 누름)
const link = await UdpPunchConnection.punch(relay, true, ["tcp", "udp"], null);

// 받는 쪽 (상대의 offer가 도착한 뒤)
const link = await UdpPunchConnection.punch(relay, false, ["tcp", "udp"], offer);

const tcp: TcpConnection = new DataPunchConnection(link);
const video: UdpConnection = new VideoPunchConnection(link);
```

- 펀칭은 연결 하나를 맺고, `TcpConnection`과 `UdpConnection`은 그 하나를 같이 쓴다.
- offer는 Message로 담지 않는다. 중계로만 오간다.
- 누가 거는 쪽인지는 밖에서 정한다. 시작한 쪽이 거는 쪽이고, 동시에 시작하면 id가 작은 쪽만 살린다.

## 나누어 보내기

- 메시지를 나누는 일은 UDP 펀칭과 관련이 없으므로 연결 클래스(`UdpPunchConnection`, `DataPunchConnection`)에 넣지 않는다.
- `MessageTransfer`가 `TcpConnection`을 가지고 쓰는 방식(포함)으로, 연결 위에 얹는다. 연결 쪽은 크기가 작은 조각 Message만 다룬다.
- `Connection`을 감싸는 방식(`TcpConnection`을 구현하면서 아래 `TcpConnection`을 가짐)은 택하지 않았다. 진행률과 취소를 `send`/`handle`로는 전달할 수 없기 때문이다.

```
앱
 └ MessageTransfer     ← 나누고 합침, 진행률, 취소
    └ TcpConnection (DataPunchConnection)   ← 조각 하나를 보내고 받음
       └ UdpPunchConnection                 ← 펀칭이 끝난 연결
```

## 연결 맺는 과정

`UdpPunchConnection.punch` 안에서 일어나는 일이다. 중계 서버를 거치는 길(`Relay`)은 `offer`, `answer`를 건네는 데만 쓰고, 그 뒤로는 서로 직접 주고받는다.

```mermaid
sequenceDiagram
    participant AP as A의 punch
    participant S as STUN 서버
    participant R as 중계 (Supabase)
    participant BP as B의 punch

    Note over AP: 사용자가 연결하기 클릭
    AP->>AP: RTCPeerConnection 만들기
    AP->>AP: types에 맞춰 DataChannel, video 트랜시버 준비 (offer 전)
    AP->>AP: createOffer
    AP->>S: 내 공인 주소는?
    S-->>AP: 공인 주소 (srflx 후보)
    AP->>R: offer
    R->>BP: A의 offer 도착

    BP->>BP: RTCPeerConnection 만들기
    BP->>BP: types에 맞춰 준비
    BP->>BP: A의 offer 등록
    BP->>BP: createAnswer
    BP->>S: 내 공인 주소는?
    S-->>BP: 공인 주소 (srflx 후보)
    BP->>R: answer
    R->>AP: B의 answer 도착
    AP->>AP: B의 answer 등록

    Note over AP,BP: 여기서부터 서버를 거치지 않고 직접 주고받음
    par 양쪽이 동시에 홀 펀칭
        AP->>BP: ICE 확인 패킷 (상대 후보 주소로)
    and
        BP->>AP: ICE 확인 패킷 (상대 후보 주소로)
    end

    alt 어느 후보 쌍이 통함
        AP->>BP: DTLS 핸드셰이크 (암호화)
        BP-->>AP: DTLS 핸드셰이크 응답
        Note over AP,BP: DataChannel 열림 또는 영상 준비 완료
        Note over AP,BP: 양쪽 punch가 연결이 완료된 UdpPunchConnection을 돌려줌
    else 어느 쌍도 안 통함
        Note over AP,BP: 시간 초과, punch가 예외로 끝남
    end
```

- offer와 answer(SDP)에는 후보 목록(ip:port), ICE 인증값(ufrag, pwd), DTLS 지문, 연결 종류(DataChannel 또는 video)가 담겨 있다. ip:port만으로는 연결할 수 없다.
- 후보 수집이 끝난 SDP를 한 번에 보낸다. 나눠 보내는 방식(trickle ICE)은 쓰지 않는다.
- 공유기 종류(대칭형 NAT 등)에 따라 홀 펀칭이 안 될 수 있고, 중계 서버(TURN)가 없으면 방법이 없다.

## 중계 연결 과정

### 1. 중계 서버에 접속 (앱을 열 때 한 번)

기존 코드(`peer-manager.ts`의 `start`) 기준이다. 중계 서버와는 WebSocket(TCP)으로 연결하고, 공인 IP는 STUN(UDP)으로 따로 알아낸다.

```mermaid
sequenceDiagram
    participant A as 내 앱
    participant S as Supabase Realtime
    participant ST as STUN 서버
    participant O as 다른 접속자

    A->>S: WebSocket 접속 (TCP, wss)
    A->>S: lobby 채널 구독 (presence key = 내 id)
    S-->>A: SUBSCRIBED
    A->>S: track(id, name, device, ip = 아직 null)

    A->>ST: 내 공인 주소는? (UDP)
    ST-->>A: 공인 IP (port는 버림)
    A->>S: track(id, name, device, ip) 다시 등록

    S-->>A: presence sync (접속 중인 사람 전체 목록)
    S-->>O: presence sync (내가 목록에 추가됨)
    Note over A: 목록에서 나를 빼고 peers에 저장
```

- 중계 서버에 올라가는 정보는 `id`, `name`, `device`, `ip`뿐이다. port는 올리지 않는다.
- presence는 중계 서버의 메모리에 있고, 접속이 끊기면 사라진다.

### 2. 중계로 메시지 보내기 (연결할 때마다)

`Relay`의 `send`와 `receive`가 하는 일이다. `offer`, `answer`는 이 방식으로 오간다.

```mermaid
sequenceDiagram
    participant A as A의 Relay
    participant S as Supabase Realtime
    participant B as B의 Relay
    participant C as 다른 접속자 C

    A->>S: send(message)를 broadcast로 보냄 (from, to = B, sid, type, sdp)
    S->>B: 로비 전체에 전달
    S->>C: 로비 전체에 전달
    Note over B: 형태 검사 후 to가 나인지 확인, 맞으니 처리
    Note over C: to가 내가 아니므로 버림
    B->>B: receive()가 메시지를 돌려줌
```

- 중계는 `to`로 상대를 가리지 않고 로비 전체에 뿌린다. 받는 쪽이 `to`가 자기 id인지 보고 걸러낸다.
- 보낸 사람 자신에게는 돌아오지 않는다 (`broadcast: { self: false }`).
- 중계는 저장하지 않는다. 받는 쪽이 접속해 있지 않으면 전달되지 않는다.
