import { useStore } from "../stores/devices";

export function SettingsPage() {
  const { adb, version } = useStore();
  return (
    <div>
      <h1 className="text-xl font-semibold">Settings</h1>
      <div className="card p-5 mt-5 max-w-2xl text-sm space-y-3">
        <div className="flex justify-between"><span style={{ color: "var(--color-dim)" }}>DroidLink version</span><span>{version || "0.1.0 (Phase 1–2)"}</span></div>
        <div className="flex justify-between"><span style={{ color: "var(--color-dim)" }}>ADB path</span><span className="font-mono text-xs">{adb.path ?? "not found"}</span></div>
        <div className="flex justify-between"><span style={{ color: "var(--color-dim)" }}>ADB path override</span><span className="font-mono text-xs">DROIDLINK_ADB_PATH env var</span></div>
        <p className="text-xs pt-2" style={{ color: "var(--color-dim)" }}>
          Security: the renderer has no Node access (contextIsolation on, sandbox on, strict CSP). Every bridge call is
          allowlisted in the preload script and validated in the main process — see docs/SECURITY.md.
        </p>
      </div>
    </div>
  );
}
