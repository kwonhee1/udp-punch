# 예전 코드 방식 (이벤트 방식)

`web/src/lib/peer-manager.ts`의 연결 흐름이다. 새 설계(`out.md`)와 별개로, 비교용으로 그렸다.
메시지가 도착하면 해당 객체의 메서드를 바로 호출하는 방식이라, 기다리는 `receive`가 없다.

```mermaid
sequenceDiagram
    participant AP as A의 PeerManager
    participant AC as A의 Connection (RtcLink)
    participant S as Supabase (로비 중계)
    participant BP as B의 PeerManager
    participant BC as B의 Connection (RtcLink)
    participant ST as STUN 서버

    Note over AP: 사용자가 연결하기 클릭
    AP->>AP: connect → connectTo
    AP->>AP: 같은 네트워크면 LocalConnection, 아니면 PunchConnection 선택
    AP->>AP: newSession (20초 타이머 시작), 상태 gathering
    AP->>AC: createOffer()
    AC->>AC: DataChannel, video 트랜시버 만들기
    AC->>AC: setLocalDescription(offer)
    AC->>ST: 내 공인 주소는?
    ST-->>AC: 공인 주소
    AC-->>AP: offer SDP (후보 수집 완료, 방식에 맞게 후보 거름)
    AP->>S: send(offer: to, sid, sdp, local)
    AP->>AP: 상태 waiting (여기서 함수는 끝남, 기다리며 멈추지 않음)

    S->>BP: broadcast signal (나에게 온 것만 처리)
    BP->>BP: handleSignal(offer)
    BP->>BP: 동시 시작이면 id가 작은 쪽 offer만 살림
    BP->>BP: newSession (20초 타이머 시작), 상태 gathering
    BP->>BC: createAnswer(offer SDP)
    BC->>BC: setRemoteDescription(offer)
    BC->>BC: video 방향을 sendrecv로 변경
    BC->>BC: setLocalDescription(answer)
    BC->>ST: 내 공인 주소는?
    ST-->>BC: 공인 주소
    BC-->>BP: answer SDP
    BP->>S: send(answer: to, sid, sdp)
    BP->>BP: 상태 punching

    S->>AP: broadcast signal (나에게 온 것만 처리)
    AP->>AP: handleSignal(answer)
    AP->>AP: 세션 있음, 거는 쪽, sid 같음, 첫 answer인지 검사
    AP->>AC: acceptAnswer(answer SDP)
    AC->>AC: setRemoteDescription(answer)
    AP->>AP: 상태 punching

    Note over AC,BC: 여기서부터 서버를 거치지 않고 직접 주고받음
    par 양쪽이 동시에 홀 펀칭
        AC->>BC: ICE 확인 패킷
    and
        BC->>AC: ICE 확인 패킷
    end

    AC-->>AP: onEvent connected (DataChannel open)
    BC-->>BP: onEvent connected (DataChannel open)
    AP->>AP: 상태 connected, 타이머 해제
    BP->>BP: 상태 connected, 타이머 해제
    AC->>BC: ping (거는 쪽이 첫 왕복 측정)

    Note over AP,BP: 20초 안에 connected가 안 되면 failed (시간 초과)
```

## 새 설계와 다른 점

| | 예전 (이벤트 방식) | 새 설계 (`init`이 기다리는 방식) |
|---|---|---|
| 호출하는 쪽 | `PeerManager`가 `createOffer`, `createAnswer`, `acceptAnswer`를 각각 호출 | `init` 하나가 안에서 순서대로 호출 |
| 메시지가 도착하면 | 해당 세션의 메서드를 바로 호출 | `receive()`가 큐에서 꺼내 줌 |
| 시간 초과 | `PeerManager`가 세션마다 타이머 관리 | `init`이 거부(throw) |
