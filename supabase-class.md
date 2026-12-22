# Class Documentation

Supabase Realtime(`@supabase/supabase-js` 2.119, 외부 라이브러리)의 클래스 구조. 이 프로젝트가 쓰는 부분만 적었다.

## 시작점
createClient(url, key, options) → client.channel(topic, options) → channel.subscribe(callback)

## 클래스별 책임

### SupabaseClient
Supabase 서버와의 접속을 맡는다. 이 프로젝트는 Realtime만 쓴다.
`channel(name, opts)`로 채널을 만들고, `removeAllChannels()`로 접속한 채널을 모두 정리한다.
`createClient`가 만든다. 접속(start)마다 새로 만들어 이전 채널과 섞이지 않게 한다.

### RealtimeChannel
같은 topic을 구독한 접속자들이 함께 쓰는 통로 하나다. 두 가지 기능을 쓴다.
- **presence**: 접속 중인 기기 목록. `track(payload)`로 내 정보를 올리고, 변하면 `sync` 이벤트가 오며 `presenceState()`로 전체 목록을 읽는다. DB에 저장되지 않고 접속이 끊기면 사라진다.
- **broadcast**: 메시지를 채널 전체에 뿌린다. `send({ type: "broadcast", event, payload })`로 보내고 `on("broadcast", { event }, callback)`으로 받는다. 저장되지 않으므로 그때 접속해 있는 구독자만 받는다. 받는 쪽을 고르는 기능이 없어서 수신자가 `to`를 보고 거른다.

`subscribe(callback)`을 불러야 접속이 시작되고, 상태가 `SUBSCRIBED`, `TIMED_OUT`, `CLOSED`, `CHANNEL_ERROR` 중 하나로 callback에 온다. `on`은 `subscribe` 전에 등록한다.

## 클래스 다이어그램

```mermaid
classDiagram
    class SupabaseClient {
        +channel(name: string, opts: RealtimeChannelOptions) RealtimeChannel
        +removeChannel(channel: RealtimeChannel) Promise~RealtimeRemoveChannelResponse~
        +removeAllChannels() Promise~RealtimeRemoveChannelResponse[]~
    }

    class RealtimeChannel {
        +topic: string
        +on(type: string, filter: object, callback: function) RealtimeChannel
        +subscribe(callback: function, timeout: number) RealtimeChannel
        +presenceState() RealtimePresenceState
        +track(payload: object) Promise~RealtimeChannelSendResponse~
        +untrack() Promise~RealtimeChannelSendResponse~
        +send(args: object) Promise~RealtimeChannelSendResponse~
        +unsubscribe(timeout: number) Promise~RealtimeChannelSendResponse~
    }

    SupabaseClient --> RealtimeChannel : creates
```

## 외부 의존
- Supabase Realtime 서버 : WebSocket(TCP, wss)으로 접속한다. presence 상태는 이 서버의 메모리에 있고 DB 테이블이 아니다.
- 설정 : `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`가 필요하다.
