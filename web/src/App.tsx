import { LogPanel } from "./components/LogPanel";
import { MeCard } from "./components/MeCard";
import { Messages } from "./components/Messages";
import { PeerList } from "./components/PeerList";
import { RemoteScreens } from "./components/RemoteScreens";
import { ReceivedFiles } from "./components/ReceivedFiles";
import { usePeerManager } from "./hooks/usePeerManager";

const CONFIG = { supabaseUrl: __SUPABASE_URL__, supabaseKey: __SUPABASE_KEY__ };

export default function App() {
  const [manager, snapshot] = usePeerManager(CONFIG);
  return (
    <main>
      <h1>UDP 홀 펀칭</h1>
      <MeCard manager={manager} snapshot={snapshot} />
      <PeerList manager={manager} snapshot={snapshot} />
      <Messages messages={snapshot.messages} />
      <RemoteScreens snapshot={snapshot} />
      <ReceivedFiles files={snapshot.files} />
      <LogPanel logs={snapshot.logs} />
    </main>
  );
}
