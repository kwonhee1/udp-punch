import type { ChatMessage } from "../lib/peer-manager";

export function Messages({ messages }: { messages: readonly ChatMessage[] }) {
  return (
    <section className="card">
      <h2>메시지</h2>
      {messages.length === 0 ? (
        <div className="empty">연결된 상대와 주고받은 메시지가 여기에 나타납니다.</div>
      ) : (
        <ul className="messages">
          {messages.map((m: ChatMessage) => (
            <li className={m.mine ? "message mine" : "message"} key={m.id}>
              <div className="label">{m.mine ? `나 → ${m.peerName}` : m.peerName}</div>
              <div className="bubble">{m.text}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
