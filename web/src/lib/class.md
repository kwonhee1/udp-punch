# Class Documentation

## 시작점
PeerManager.start()

## 클래스별 책임

### PeerManager
로비(접속 기기 목록)와 상대별 연결을 관리한다.
상대를 누르면 중계로 SDP를 주고받아 펀칭을 끝낸 연결을 만들고, 상대별로 보관하며 주기적으로 살아 있는지 확인한다.
화면에는 subscribe / getSnapshot으로 상태만 넘기고, 파일 보내기와 화면 공유 요청도 여기서 받는다.

### Connection (Interface)
상대 한 명과의 연결이 지켜야 할 약속이다 (send, handle, isArrive, close).
TcpConnection은 DataChannel처럼 순서와 전달이 보장되는 연결, UdpConnection은 영상 같은 실시간 연결이다.
ConnectionTypes에 연결 종류별 인터페이스를 모아 두며, 새 종류는 여기에 한 줄을 추가한다.

### UdpPunchConnection (추상 클래스)
UDP 홀 펀칭을 담당한다. RTCPeerConnection으로 offer/answer를 만들고, 중계로 SDP를 주고받고, 연결이 완료될 때까지 기다린다.
연결 위에서 무엇을 주고받는지는 하위 클래스가 beforeOffer, afterRemote에서 자기 채널을 만들어 정한다. 20초 안에 안 되면 실패한다.

### DataPunchConnection (implements TcpConnection)
UdpPunchConnection을 상속한다. DataChannel로 Message를 주고받는다.
보내는 쪽 버퍼가 차면 비워질 때까지 send가 기다린다.

### VideoPunchConnection (implements UdpConnection)
UdpPunchConnection을 상속한다. 미리 만들어 둔 영상 통로의 트랙을 바꿔 끼워 화면을 보내고, 상대 영상이 흐르기 시작하면 알린다.

### ConnectionFactory
연결 종류별로 연결을 만드는 방법(creators)을 모아 둔다. 새 종류를 빼먹으면 컴파일 에러가 난다.

### Relay (Interface)
연결을 맺기 전에 SDP를 상대에게 건네는 통로다. 펀칭이 끝나면 쓰지 않는다.

### SupabaseRelay (implements Relay)
Supabase Realtime 채널로 SDP를 주고받는다. 상대 한 명, 연결 한 건마다 하나씩 만든다.
먼저 도착한 메시지는 받아 두었다가 receive가 불리면 돌려준다.

### RelayMessage
중계로 오가는 메시지 한 건이다. 보낸 사람, 받는 사람, 연결 id(sid), 연결 종류, offer/answer 구분, SDP를 가진다.

### Message
상대와 주고받는 메시지 한 건이다. 종류는 ping, pong, text, file, video이다.
큰 메시지의 조각 정보(ChunkInfo)를 가질 수 있고, 전송용으로 바꾸고(serialize) 되돌릴 때(deserialize) 형식을 검사한다.

### MessageTransfer
TcpConnection 위에서 큰 메시지(text, file)를 조각으로 나누어 보내고, 받은 조각을 다시 합친다.
보내는 중인 메시지를 취소할 수 있고, 조각이 오다 멈춘 메시지는 버린다.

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
        +get(peerId: string, type: ConnectionType) Connection
        +subscribe(fn: function) function
        +getSnapshot() Snapshot
    }

    class Connection {
        <<interface>>
        +send(message: Message) Promise~void~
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
        <<abstract>>
        #pc: RTCPeerConnection
        +makeOffer() Promise~string~
        +acceptAnswer(answerSdp: string) Promise~void~
        +makeAnswer(offerSdp: string) Promise~string~
        #beforeOffer() void
        #afterRemote() void
        +isArrive() boolean
        +close() void
    }

    class DataPunchConnection {
        +punch(relay: Relay, isCaller: boolean)$ Promise~DataPunchConnection~
    }

    class VideoPunchConnection {
        +punch(relay: Relay, isCaller: boolean)$ Promise~VideoPunchConnection~
    }

    class ConnectionFactory {
        +creators$ Creators
    }

    class Relay {
        <<interface>>
        +send(message: RelayMessage) Promise~void~
        +receive() Promise~RelayMessage~
    }

    class SupabaseRelay {
        +deliver(message: RelayMessage) void
        +close() void
    }

    class RelayMessage {
        +from: string
        +to: string
        +sid: string
        +connection: ConnectionType
        +type: offer | answer
        +sdp: string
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

    Connection <|-- TcpConnection
    Connection <|-- UdpConnection
    UdpPunchConnection <|-- DataPunchConnection : extends
    UdpPunchConnection <|-- VideoPunchConnection : extends
    TcpConnection <|.. DataPunchConnection : implements
    UdpConnection <|.. VideoPunchConnection : implements
    Relay <|.. SupabaseRelay : implements
    ConnectionFactory ..> DataPunchConnection : creates
    ConnectionFactory ..> VideoPunchConnection : creates
    UdpPunchConnection ..> Relay : SDP 교환
    Relay ..> RelayMessage : 주고받음
    PeerManager --> Connection : 상대별로 보관
    PeerManager ..> SupabaseRelay : creates
    PeerManager --> MessageTransfer : 상대별로 보관
    MessageTransfer --> TcpConnection : has
    MessageTransfer ..> Message : 나누고 합침
    Connection ..> Message : 주고받음
```

## 외부 의존
- Supabase Realtime : presence(접속 기기 목록), broadcast(offer·answer 전달)
- WebRTC : RTCPeerConnection(펀칭), DataChannel(Message 전송), 영상 트랜시버(화면 공유)
- getDisplayMedia (브라우저) : 내 화면 캡처 (사용자 클릭 직후에만 허용)
- STUN 서버 (stun.l.google.com:19302) : 공인 주소 확인
