# Class Documentation

## 시작점
PeerManager.start()

## 클래스별 책임

### PeerManager
로비(접속 기기 목록)와 상대별 연결을 관리한다.
상대 공인 IP가 같으면 LocalConnection, 다르면 PunchConnection을 만들어 연결한다.
화면에는 subscribe / getSnapshot으로 상태만 넘긴다.
파일 보내기와 화면 공유 요청도 여기서 받아 해당 상대의 Connection에 전달한다.

### Session
상대 한 명과의 연결 1건을 나타낸다.
Connection과 화면에 보여 줄 상태(view: 연결 상태, 파일 보내기 결과, 화면 공유 상태 등)를 함께 가진다.

### Connection (Interface)
상대 한 명과의 연결이 지켜야 할 약속이다.
PeerManager는 구현체를 모르고 이 인터페이스로만 연결을 다룬다.

### PunchConnection, LocalConnection (구현체)
Connection을 구현한다.
PunchConnection은 host 후보를 빼고 공인 주소로, LocalConnection은 모든 후보를 보내 같은 네트워크 내부 주소로 연결한다.

### RtcLink
두 구현체가 같이 쓰는 WebRTC 부분이다.
RTCPeerConnection과 DataChannel, 후보 수집 대기, ping/pong, 파일 송수신, 화면 공유(video 트랙)를 맡는다.

### Message
상대와 주고받는 메시지 한 건(ping, pong, text, file)을 나타낸다.
아직 어디에도 연결되어 있지 않다. RtcLink는 자기 파일 안의 별도 Message 타입을 쓴다.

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
        +subscribe(fn: function) function
        +getSnapshot() Snapshot
    }

    class Session {
        +sid: string
        +conn: Connection
        +view: SessionView
    }

    class Connection {
        <<interface>>
        +createOffer() Promise~string~
        +createAnswer(offerSdp: string) Promise~string~
        +acceptAnswer(answerSdp: string) Promise~void~
        +ping() void
        +sendFile(file: File) Promise~void~
        +maxFileSize() number | null
        +startScreenShare() Promise~void~
        +stopScreenShare() void
        +close() void
    }

    class PunchConnection
    class LocalConnection

    class RtcLink {
        +offer() Promise~string~
        +answer(offerSdp: string) Promise~string~
        +acceptAnswer(answerSdp: string) Promise~void~
        +ping() void
        +sendFile(file: File) Promise~void~
        +maxFileSize() number | null
        +startScreenShare() Promise~void~
        +stopScreenShare() void
        +close() void
    }

    class Message {
        +type: MessageType
        +data: number | string | ArrayBuffer
        +size: number
        +mime: string | null
        +ping(t: number)$ Message
        +pong(t: number)$ Message
        +text(data: string)$ Message
        +file(data: ArrayBuffer, mime: string)$ Message
    }

    Connection <|.. PunchConnection : implements
    Connection <|.. LocalConnection : implements
    PeerManager --> Session : manages many
    Session --> Connection : has
    PeerManager ..> PunchConnection : creates
    PeerManager ..> LocalConnection : creates
    PunchConnection --> RtcLink : uses
    LocalConnection --> RtcLink : uses
```

## 외부 의존
- Supabase Realtime : presence(접속 기기 목록), broadcast(offer·answer 전달)
- WebRTC : 연결, DataChannel 파일 전송, video 트랙 화면 공유
- getDisplayMedia (브라우저) : 내 화면 캡처 (사용자 클릭 직후에만 허용)
- STUN 서버 (stun.l.google.com:19302) : 공인 주소 확인
