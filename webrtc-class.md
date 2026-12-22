# Class Documentation

WebRTC(브라우저 내장 API)의 클래스 구조.

## 시작점
new RTCPeerConnection(config)

## 클래스별 책임

### RTCPeerConnection
상대 한 명과의 연결 1건 전체를 맡는다.
STUN으로 내 공인 주소를 알아내 후보(candidate)를 모으고, offer/answer SDP로 상대와 주소 정보를 맞춘 뒤 UDP 홀 펀칭으로 연결한다.
DataChannel과 영상 트랜시버는 모두 이 연결 하나 위에서 동작한다.

### RTCDataChannel
RTCPeerConnection 위에서 문자열이나 바이너리를 주고받는 통로다.
기본 설정은 순서와 전달이 보장된다(TCP처럼 동작하지만 실제로는 SCTP over DTLS over UDP).
메시지 하나의 최대 크기는 연결마다 다르다.

### RTCRtpTransceiver
영상 같은 미디어 한 줄기(보내기 + 받기)를 나타낸다.
sender와 receiver를 한 쌍으로 묶고, 방향(direction)으로 보내기·받기 허용 여부를 정한다.
offer를 만들 때 포함되어야 하므로 연결을 맺기 전에 만든다.

### RTCRtpSender
트랜시버에서 내보내는 쪽이다.
replaceTrack으로 재협상 없이 보내는 트랙을 바꾸거나(null이면 중지) 끌 수 있다.

### RTCRtpReceiver
트랜시버에서 받는 쪽이다.
상대가 보내는 영상 트랙(track)을 가진다.

### MediaStream, MediaStreamTrack
MediaStreamTrack은 영상 또는 소리 한 줄기이고, MediaStream은 그 트랙들의 묶음이다.
화면 캡처(getDisplayMedia)의 결과도 MediaStream이다.

## 클래스 다이어그램

```mermaid
classDiagram
    class RTCPeerConnection {
        +iceConnectionState: RTCIceConnectionState
        +connectionState: RTCPeerConnectionState
        +iceGatheringState: RTCIceGatheringState
        +sctp: RTCSctpTransport | null
        +createOffer() Promise~RTCSessionDescriptionInit~
        +createAnswer() Promise~RTCSessionDescriptionInit~
        +setLocalDescription(desc: RTCSessionDescriptionInit) Promise~void~
        +setRemoteDescription(desc: RTCSessionDescriptionInit) Promise~void~
        +createDataChannel(label: string) RTCDataChannel
        +addTransceiver(kind: string, init: RTCRtpTransceiverInit) RTCRtpTransceiver
        +getTransceivers() RTCRtpTransceiver[]
        +getStats() Promise~RTCStatsReport~
        +close() void
        +onicecandidate: function
        +oniceconnectionstatechange: function
        +onicegatheringstatechange: function
        +ondatachannel: function
        +ontrack: function
    }

    class RTCDataChannel {
        +readyState: RTCDataChannelState
        +binaryType: string
        +send(data: string | ArrayBuffer) void
        +close() void
        +onopen: function
        +onmessage: function
        +onclose: function
    }

    class RTCRtpTransceiver {
        +direction: RTCRtpTransceiverDirection
        +sender: RTCRtpSender
        +receiver: RTCRtpReceiver
    }

    class RTCRtpSender {
        +replaceTrack(track: MediaStreamTrack | null) Promise~void~
    }

    class RTCRtpReceiver {
        +track: MediaStreamTrack
    }

    class MediaStream {
        +getTracks() MediaStreamTrack[]
        +getVideoTracks() MediaStreamTrack[]
    }

    class MediaStreamTrack {
        +kind: string
        +stop() void
        +onended: function
        +onmute: function
        +onunmute: function
    }

    RTCPeerConnection --> RTCDataChannel : creates / receives
    RTCPeerConnection --> RTCRtpTransceiver : manages many
    RTCRtpTransceiver --> RTCRtpSender : has
    RTCRtpTransceiver --> RTCRtpReceiver : has
    RTCRtpSender ..> MediaStreamTrack : sends
    RTCRtpReceiver --> MediaStreamTrack : receives
    MediaStream o-- MediaStreamTrack : groups
```

## 외부 의존
- STUN 서버 (예: stun.l.google.com:19302) : 내 공인 주소 확인 (ICE 후보 수집)
- 시그널링 : WebRTC는 SDP를 상대에게 전달하는 방법을 제공하지 않는다. 앱이 별도 통로로 주고받아야 한다.
- getDisplayMedia (브라우저) : 화면 캡처 MediaStream 제공. 사용자 클릭 직후에만 허용된다.
