import { Cable, RefreshCw, Wifi } from "lucide-react";
import { useStore } from "../stores/devices";

export function ConnectionPage() {
  const { devices, adb, refresh } = useStore();
  const restart = async () => { await window.droidlink?.restartAdb(); void refresh(); };
  return (
    <div>
      <h1 className="text-xl font-semibold">Connection Manager</h1>
      <div className="grid gap-4 mt-5 max-w-3xl">
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Cable size={20} style={{ color: "var(--color-accent)" }} />
              <div>
                <div className="font-medium">USB via ADB</div>
                <div className="text-xs font-mono" style={{ color: "var(--color-dim)" }}>{adb.path ?? "adb not found"}</div>
              </div>
            </div>
            <span className="flex items-center gap-1.5 text-xs">
              <span className="dot" style={{ background: adb.available ? "var(--color-ok)" : "var(--color-bad)" }} />
              {adb.available ? "Available" : "Not found"}
            </span>
          </div>
          <p className="text-sm mt-3" style={{ color: "var(--color-dim)" }}>
            {devices.length === 0
              ? "No devices on this transport yet. Plug in your phone with USB debugging enabled."
              : devices.map((d) => `${d.model} — ${d.state}`).join(" · ")}
          </p>
          <button className="btn mt-3" onClick={() => void restart()}><RefreshCw size={14} /> Restart ADB server</button>
        </div>
        <div className="card p-5">
          <div className="flex items-center gap-3">
            <Wifi size={20} style={{ color: "var(--color-dim)" }} />
            <div>
              <div className="font-medium">Wi-Fi / Wireless Debugging</div>
              <div className="text-xs" style={{ color: "var(--color-dim)" }}>Phase 6 — QR pairing + authenticated wireless sessions. USB devices stay usable meanwhile.</div>
            </div>
          </div>
        </div>
        <div className="card p-5">
          <div className="font-medium">Remote (Internet)</div>
          <div className="text-xs mt-1" style={{ color: "var(--color-dim)" }}>
            Phase 8 — WebRTC via the DroidLink signaling backend with TURN relay. Backend runs separately (see README).
          </div>
        </div>
      </div>
    </div>
  );
}
