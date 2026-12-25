import { useEffect, useState } from "react";
import { Camera, Circle, MonitorSmartphone, Square, Video } from "lucide-react";
import { useStore } from "../stores/devices";
import type { MirrorOptions, MirrorState } from "../../preload/index.js";

const PRESETS: Record<string, { label: string; opts: MirrorOptions }> = {
  low: { label: "Low (fast, weak Wi-Fi/USB)", opts: { maxSize: 480, maxFps: 15, bitrateMbps: 1 } },
  balanced: { label: "Balanced (recommended)", opts: { maxSize: 720, maxFps: 30, bitrateMbps: 2 } },
  high: { label: "High", opts: { maxSize: 1080, maxFps: 60, bitrateMbps: 8 } },
  maximum: { label: "Maximum (native res)", opts: { maxSize: 0, maxFps: 60, bitrateMbps: 16 } },
};

export function MirrorPage() {
  const devices = useStore((s) => s.devices);
  const authorized = devices.filter((d) => d.state === "device");
  const serial = authorized[0]?.serial;
  const [preset, setPreset] = useState("balanced");
  const [recordPath, setRecordPath] = useState<string | null>(null);
  const [state, setState] = useState<MirrorState>({ running: false });
  const [busy, setBusy] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.droidlink?.mirrorStatus().then(setState).catch(() => undefined);
    return window.droidlink?.onMirrorChanged(setState);
  }, []);

  const start = async () => {
    if (!serial) return;
    setBusy(true); setError(null);
    try {
      const s = await window.droidlink?.startMirror(serial, { ...PRESETS[preset]!.opts, recordPath: recordPath ?? undefined });
      if (s) setState(s);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const stop = async () => { await window.droidlink?.stopMirror(); setState({ running: false }); };
  const screenshot = async () => {
    if (!serial) return;
    setError(null);
    try {
      const r = await window.droidlink?.screenshot(serial);
      setShot(r ? `Saved ${r.path} (${Math.round(r.bytes / 1024)} KB)` : null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div>
      <h1 className="text-xl font-semibold flex items-center gap-2"><MonitorSmartphone size={20} /> Screen Mirror</h1>
      <p className="text-sm mt-1 max-w-2xl" style={{ color: "var(--color-dim)" }}>
        Real-time H.264 mirroring over USB via the scrcpy transport engine (GPL-3.0 separate binary,
        provisioned by <span className="font-mono text-xs">scripts/get-scrcpy.ps1</span>). It opens its own
        window on your laptop and forwards your mouse/keyboard to the phone while open.
        The native MediaProjection + WebRTC in-app player replaces this window in the native Phase 3 step.
      </p>
      {authorized.length === 0 ? (
        <div className="card p-6 mt-5 max-w-2xl text-sm" style={{ color: "var(--color-dim)" }}>
          No authorized device yet — connect your phone via USB (Dashboard) first.
        </div>
      ) : (
        <div className="card p-5 mt-5 max-w-2xl">
          <div className="text-sm">
            Device: <b>{authorized[0]!.model}</b> · {authorized[0]!.screenWidth}×{authorized[0]!.screenHeight}
          </div>
          <div className="flex items-center gap-2 mt-3 text-sm flex-wrap">
            <span className="dot pulse shrink-0" style={{ background: state.running ? "var(--color-ok)" : "var(--color-dim)", opacity: state.running ? 1 : 0.5 }} />
            <span className="font-medium shrink-0">{state.running ? `Mirroring since ${state.startedAt?.slice(11, 19)}` : "Not mirroring"}</span>
            {state.error && <span className="break-all" style={{ color: "var(--color-bad)" }}>— {state.error}</span>}
          </div>
          <div className="mt-4 space-y-3">
            <label className="block text-sm">
              Quality preset
              <select className="btn ml-2" value={preset} onChange={(e) => setPreset(e.target.value)} disabled={state.running}>
                {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            <div className="flex items-center gap-2 text-sm flex-wrap">
              <Video size={15} />
              <span>{recordPath ? <span className="font-mono text-xs break-all">{recordPath}</span> : "Not recording the mirror window"}</span>
              <button className="btn" disabled={state.running} onClick={async () => setRecordPath(await window.droidlink?.pickRecordPath() ?? null)}>Choose .mp4…</button>
              {recordPath && <button className="btn" disabled={state.running} onClick={() => setRecordPath(null)}>Clear</button>}
            </div>
          </div>
          <div className="flex gap-2 mt-5 flex-wrap">
            {!state.running ? (
              <button className="btn btn-primary" disabled={busy || !serial} onClick={() => void start()}><Circle size={13} /> Start mirroring</button>
            ) : (
              <button className="btn" onClick={() => void stop()}><Square size={13} /> Stop</button>
            )}
            <button className="btn" disabled={!serial} onClick={() => void screenshot()}><Camera size={14} /> Take screenshot</button>
          </div>
          {shot && <p className="text-xs mt-3" style={{ color: "var(--color-ok)" }}>{shot}</p>}
          {error && <p className="text-xs mt-3" style={{ color: "var(--color-bad)" }}>{error}</p>}
          <p className="text-xs mt-4" style={{ color: "var(--color-dim)" }}>
            Tip: scrcpy's own window accepts your keyboard/mouse directly (that's Phase 4 control working too).
            Use the Remote Control page for programmatic taps/keys without the scrcpy window focus.
          </p>
        </div>
      )}
    </div>
  );
}
