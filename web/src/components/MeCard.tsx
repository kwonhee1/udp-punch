import type { PeerManager, Snapshot } from "../lib/peer-manager";

export function MeCard({ manager, snapshot }: { manager: PeerManager; snapshot: Snapshot }) {
  const { me, lobby, ipProbed, networkTesting } = snapshot;
  return (
    <section className="card me">
      <div>
        <div className="label">내 기기</div>
        <div className="name">{me.name}</div>
        <div className="label">{me.device}</div>
      </div>
      <div className="right">
        <div className="label">내 공인 주소</div>
        <div className="mono">{ipProbed ? (me.ip ?? "확인 실패") : "확인 중…"}</div>
        <div className="label">{lobby}</div>
        <button className="ghost" onClick={() => manager.testNetwork()} disabled={networkTesting}>
          {networkTesting ? "시험 중…" : "네트워크 시험"}
        </button>
      </div>
    </section>
  );
}
