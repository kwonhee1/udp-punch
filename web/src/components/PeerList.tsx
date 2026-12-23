import { useState, type FormEvent } from "react";
import type { PeerInfo, PeerManager, PeerState, PeerView, Snapshot } from "../lib/peer-manager";

const STATE_TEXT: Record<PeerState, [string, "ok" | "warn" | "err" | "muted"]> = {
  connecting: ["연결 중… (홀 펀칭)", "warn"],
  connected: ["연결됨", "ok"],
  failed: ["실패", "err"],
  closed: ["연결 끊김", "err"],
};

const RETRYABLE: PeerState[] = ["failed", "closed"];

export function PeerList({ manager, snapshot }: { manager: PeerManager; snapshot: Snapshot }) {
  return (
    <section className="card">
      <h2>접속 중인 기기</h2>
      {snapshot.peers.length === 0 ? (
        <div className="empty">다른 기기에서 이 페이지를 열면 여기에 나타납니다.</div>
      ) : (
        <ul>
          {snapshot.peers.map((p) => (
            <PeerItem
              key={p.id}
              peer={p}
              view={snapshot.views[p.id]}
              sameNetwork={manager.isSameNetwork(p)}
              onConnect={() => manager.connect(p.id)}
              onPing={() => manager.ping(p.id)}
              onSendText={(text) => manager.sendText(p.id, text)}
              onSendFile={(file) => manager.sendFile(p.id, file)}
              onToggleShare={() =>
                snapshot.views[p.id]?.sharing ? manager.stopScreenShare(p.id) : manager.startScreenShare(p.id)
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface PeerItemProps {
  peer: PeerInfo;
  view: PeerView | undefined;
  sameNetwork: boolean;
  onConnect: () => void;
  onPing: () => void;
  onSendFile: (file: File) => void;
  onSendText: (text: string) => Promise<boolean>;
  onToggleShare: () => void;
}

function PeerItem({ peer, view, sameNetwork, onConnect, onPing, onSendFile, onSendText, onToggleShare }: PeerItemProps) {
  return (
    <li className="peer">
      <div className="info">
        <div className="name">
          {peer.name}
          {sameNetwork && <span className="badge">같은 네트워크</span>}
        </div>
        <div className="label">{[peer.device, peer.ip].filter(Boolean).join(" · ")}</div>
        {view && <StatusLine view={view} sameNetwork={sameNetwork} />}
        {view?.state === "connected" && <FileLine view={view} />}
      </div>
      <PeerButton
        view={view}
        onConnect={onConnect}
        onPing={onPing}
        onSendFile={onSendFile}
        onToggleShare={onToggleShare}
      />
      {view?.state === "connected" && <TextForm onSend={onSendText} />}
    </li>
  );
}

function TextForm({ onSend }: { onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);

  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (sending || !text.trim()) return;
    setSending(true);
    const sent: boolean = await onSend(text);
    // 보내는 사이에 새로 적은 내용은 지우지 않는다
    if (sent) setText((current: string): string => (current === text ? "" : current));
    setSending(false);
  };

  return (
    <form className="text-form" onSubmit={(e: FormEvent<HTMLFormElement>): void => void submit(e)}>
      <textarea rows={2} value={text} placeholder="메시지 입력" aria-label="메시지" onChange={(e): void => setText(e.target.value)} />
      <button type="submit" disabled={sending || !text.trim()}>
        보내기
      </button>
    </form>
  );
}

function StatusLine({ view, sameNetwork }: { view: PeerView; sameNetwork: boolean }) {
  const [text, cls] = view.state === "connected" && view.unstable ? (["연결 불안정 (복구를 기다리는 중)", "warn"] as const) : STATE_TEXT[view.state];
  let line = text;
  if (view.state === "connected" && view.rtt != null) line += ` · 왕복 ${view.rtt.toFixed(1)}ms`;
  if (view.state === "failed" && view.reason) line += ` (${view.reason})`;
  if (view.state === "failed" && sameNetwork) line += " · 같은 네트워크: 공유기가 기기 사이 통신을 막고 있을 수 있습니다";
  return <div className={`status ${cls}`}>{line}</div>;
}

function FileLine({ view }: { view: PeerView }) {
  const note = view.fileNote;
  return (
    <div className="status muted">
      {note && <span className={note.ok ? "ok" : "err"}>{note.text}</span>}
      {view.sharing && <span className="ok"> · 내 화면 공유 중</span>}
      {view.screenNote && <span className="err"> · {view.screenNote}</span>}
    </div>
  );
}

function PeerButton({ view, onConnect, onPing, onSendFile, onToggleShare }: Omit<PeerItemProps, "peer" | "sameNetwork" | "onSendText">) {
  if (view?.state === "connected") {
    return (
      <div className="actions">
        <button className="ghost" onClick={onPing}>
          핑
        </button>
        <button className={view.sharing ? "" : "ghost"} onClick={onToggleShare}>
          {view.sharing ? "공유 중지" : "화면 공유"}
        </button>
        <label className="button">
          파일 보내기
          <input
            type="file"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // 같은 파일을 다시 골라도 onChange가 오게
              if (file) onSendFile(file);
            }}
          />
        </label>
      </div>
    );
  }
  if (view && !RETRYABLE.includes(view.state)) {
    return <button disabled>시도 중</button>;
  }
  return <button onClick={onConnect}>{view ? "다시 시도" : "연결"}</button>;
}
