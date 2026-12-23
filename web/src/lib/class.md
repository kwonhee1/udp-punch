# Class Documentation

## 시작점
PeerManager.start()

## 클래스별 책임

### PeerManager
로비(접속 기기 목록)와 상대별 연결을 관리한다.
상대를 누르면 중계로 SDP를 주고받아 펀칭을 끝낸 연결을 만들고, 상대별로 보관하며 주기적으로 살아 있는지 확인한다.
일시적으로 끊긴(disconnected) 연결은 30초 동안 복구를 기다리고, 그 뒤에도 안 돌아오면 끊긴 것으로 정리한다.
상대 공인 IP가 같으면 같은 네트워크 방식(LocalConnection), 다르면 공인 주소 방식(UdpPunchConnection)으로 연결한다.
화면에는 subscribe / getSnapshot으로 상태만 넘기고, 파일 보내기와 화면 공유 요청도 여기서 받는다.

### Connection (Interface)
상대 한 명과의 연결이 공통으로 지켜야 할 약속이다 (isArrive, close).

### WebRtcConnection (Interface)
Connection을 확장한다. RTCPeerConnection(pc)을 노출하고, run으로 중계를 통해 SDP를 주고받아 펀칭을 끝낸다.
DataPunchConnection, VideoPunchConnection이 이 연결을 가지고 그 위에 채널을 올린다.

### UdpPunchConnection, LocalConnection (implements WebRtcConnection)
PunchBase(offer/answer 교환, 후보 수집 대기, 20초 시간 제한)를 상속한 얇은 클래스다.
UdpPunchConnection은 host 후보를 빼고 공인 주소로만, LocalConnection은 host 후보(내부 주소)까지 보내 같은 네트워크 안에서 연결한다.

### DataPunchConnection
WebRtcConnection을 가지고 그 위에 DataChannel을 올려 Message를 주고받는다 (tcp).
보내는 쪽 버퍼가 차면 비워질 때까지 send가 기다리고, 채널이 닫히면 연결도 닫는다.

### VideoPunchConnection
WebRtcConnection을 가지고 그 위에 영상 통로를 올려 화면을 주고받는다 (udp).
미리 만들어 둔 통로의 트랙을 바꿔 끼워 올리고(publish), 상대 영상이 흐르기 시작하거나 멈추면 알린다(onStream).

### ConnectionFactory
연결 종류별로 연결을 만드는 방법(creators)을 모아 둔다. local에 따라 LocalConnection 또는 UdpPunchConnection을 골라 넣는다.
새 종류를 빼먹으면 컴파일 에러가 난다.

### Relay (Interface)
연결을 맺기 전에 SDP를 상대에게 건네는 통로다. 펀칭이 끝나면 쓰지 않는다.
PeerManager가 하나만 소유하고 모든 연결이 함께 쓴다. 어느 연결인지는 보낼 때와 기다릴 때 Route로 알려 준다.
받은 메시지를 쌓아 두지 않는다. offer는 PeerManager가 연결을 맺을 때 바로 넘기고, answer는 거는 쪽 연결이 기다리는 자리(waitAnswer)로만 전달한다.

### Route
연결 한 건을 가리키는 값이다. 상대 id, 연결 종류, 연결 id(sid)를 가진다.

### Handshake
연결을 맺는 데 필요한 것을 묶은 값이다. 중계, Route, 내가 거는 쪽인지, (받는 쪽이면) 상대가 보낸 offer를 가진다.

### SupabaseRelay (implements Relay)
Supabase Realtime 채널로 SDP를 보내고, 거는 쪽이 기다리는 answer를 전달한다. 로비를 열 때 하나만 만든다.

### RelayMessage
중계로 오가는 메시지 한 건이다. 보낸 사람, 받는 사람, 연결 id(sid), 연결 종류, offer/answer 구분, SDP, 같은 네트워크 방식 여부(local)를 가진다.

### Message
상대와 주고받는 메시지 한 건이다. 종류는 ping, pong, text, file, notice(앱 알림 문자열)이다.
큰 메시지의 조각 정보(ChunkInfo)를 가질 수 있고, 전송용으로 바꾸고(serialize) 되돌릴 때(deserialize) 형식을 검사한다.

### MessageTransfer
DataPunchConnection 위에서 큰 메시지(text, file)를 조각으로 나누어 보내고, 받은 조각을 다시 합친다.
보내는 중인 메시지를 취소할 수 있고, 조각이 오다 멈춘 메시지는 버린다. 영상은 브라우저가 알아서 나누므로 쓰지 않는다.

## 클래스 다이어그램

```mermaid
classDiagram
    class PeerManager {
        +start() void
        +stop() void
        +connect(peerId: string) void
        +ping(peerId: string) void
        +sendFile(peerId: string, file: File) void
        +startScreenShare(peerId: string) void
        +stopScreenShare(peerId: string) void
        +isSameNetwork(peer: PeerInfo) boolean
        +get(peerId: string, type: ConnectionType) ConnectionTypes[K]
        +subscribe(fn: function) function
        +getSnapshot() Snapshot
    }

    class Connection {
        <<interface>>
        +isArrive() boolean
        +close() void
    }

    class WebRtcConnection {
        <<interface>>
        +pc: RTCPeerConnection
        +run(handshake: Handshake, afterRemote: function) Promise~void~
    }

    class PunchBase {
        <<abstract>>
        +local: boolean
    }

    class UdpPunchConnection
    class LocalConnection

    class DataPunchConnection {
        +connection: WebRtcConnection
        +punch(handshake: Handshake, connection: WebRtcConnection)$ Promise~DataPunchConnection~
        +send(message: Message) Promise~void~
        +handle(handler: function) void
    }

    class VideoPunchConnection {
        +connection: WebRtcConnection
        +punch(handshake: Handshake, connection: WebRtcConnection)$ Promise~VideoPunchConnection~
        +publish(stream: MediaStream) Promise~void~
        +unpublish() Promise~void~
        +onStream(handler: function) void
    }

    class ConnectionFactory {
        +creators$ Creators
    }

    class Relay {
        <<interface>>
        +send(route: Route, message: RelayMessage) Promise~void~
        +waitAnswer(route: Route) Promise~RelayMessage~
        +cancel(route: Route) void
    }

    class SupabaseRelay {
        +deliver(message: RelayMessage) boolean
        +close() void
    }

    class Route {
        +peer: string
        +connection: ConnectionType
        +sid: string
    }

    class Handshake {
        +relay: Relay
        +route: Route
        +isCaller: boolean
        +offer: string | null
    }

    class RelayMessage {
        +from: string
        +to: string
        +sid: string
        +connection: ConnectionType
        +type: offer | answer
        +sdp: string
        +local: boolean
    }

    class Message {
        +type: MessageType
        +data: MessageData
        +size: number
        +name: string | null
        +mime: string | null
        +chunk: ChunkInfo | null
        +serialize() string | ArrayBuffer
        +deserialize(raw: string | ArrayBuffer)$ Message
    }

    class MessageTransfer {
        +send(message: Message, onProgress: function) Promise~void~
        +cancel(message: Message) void
        +handle(handler: function) void
    }

    Connection <|-- WebRtcConnection
    WebRtcConnection <|.. PunchBase : implements
    PunchBase <|-- UdpPunchConnection : extends
    PunchBase <|-- LocalConnection : extends
    DataPunchConnection --> WebRtcConnection : has
    VideoPunchConnection --> WebRtcConnection : has
    ConnectionFactory ..> DataPunchConnection : creates
    ConnectionFactory ..> VideoPunchConnection : creates
    ConnectionFactory ..> UdpPunchConnection : local=false
    ConnectionFactory ..> LocalConnection : local=true
    PunchBase ..> Relay : SDP 교환
    Relay ..> RelayMessage : 주고받음
    Handshake --> Relay : has
    Handshake --> Route : has
    Relay <|.. SupabaseRelay : implements
    PeerManager --> DataPunchConnection : 상대별로 보관
    PeerManager --> VideoPunchConnection : 상대별로 보관
    PeerManager --> SupabaseRelay : 1개 소유
    PeerManager --> MessageTransfer : 상대별로 보관
    MessageTransfer --> DataPunchConnection : has
    MessageTransfer ..> Message : 나누고 합침
    DataPunchConnection ..> Message : 주고받음
```

## 외부 의존
- Supabase Realtime : presence(접속 기기 목록), broadcast(offer·answer 전달)
- WebRTC : RTCPeerConnection(펀칭), DataChannel(Message 전송), 영상 트랜시버(화면 공유)
- getDisplayMedia (브라우저) : 내 화면 캡처 (사용자 클릭 직후에만 허용)
- STUN 서버 (stun.l.google.com:19302) : 공인 주소 확인
