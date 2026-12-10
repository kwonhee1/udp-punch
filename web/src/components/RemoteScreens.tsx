import { useEffect, useRef } from "react";
import type { Snapshot } from "../lib/peer-manager";

/** 상대가 공유 중인 화면. 공유 중인 상대가 없으면 아무것도 그리지 않는다. */
export function RemoteScreens({ snapshot }: { snapshot: Snapshot }) {
  const screens = snapshot.peers.flatMap((p) => {
    const stream = snapshot.sessions[p.id]?.remoteScreen;
    return stream ? [{ id: p.id, name: p.name, stream }] : [];
  });
  if (screens.length === 0) return null;
  return (
    <section className="card">
      <h2>공유된 화면</h2>
      {screens.map((s) => (
        <ScreenVideo key={s.id} name={s.name} stream={s.stream} />
      ))}
    </section>
  );
}

function ScreenVideo({ name, stream }: { name: string; stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.srcObject = stream;
  }, [stream]);
  return (
    <figure className="screen">
      <figcaption className="label">{name}의 화면</figcaption>
      <video ref={ref} autoPlay muted playsInline controls />
    </figure>
  );
}
