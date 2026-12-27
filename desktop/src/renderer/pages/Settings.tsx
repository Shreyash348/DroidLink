import { useEffect, useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";
import { useStore } from "../stores/devices";

export const PIN_KEY = "droidlink.pin";
export const SENSITIVE_KEY = "droidlink.sensitive";

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function readPinRecord(): { salt: string; hash: string } | null {
  try {
    const raw = localStorage.getItem(PIN_KEY);
    return raw ? JSON.parse(raw) as { salt: string; hash: string } : null;
  } catch { return null; }
}

export function SettingsPage() {
  const { adb, version } = useStore();
  const [pin, setPin] = useState("");
  const [pinState, setPinState] = useState<string | null>(null);
  const [sensitiveText, setSensitiveText] = useState(() => {
    try { return localStorage.getItem(SENSITIVE_KEY) ?? ""; } catch { return ""; }
  });
  const hasPin = !!readPinRecord();

  useEffect(() => {
    const list = sensitiveText.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    void window.droidlink?.sensitiveSetList(list).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveSensitive = () => {
    try { localStorage.setItem(SENSITIVE_KEY, sensitiveText); } catch { /* noop */ }
    const list = sensitiveText.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    void window.droidlink?.sensitiveSetList(list).catch(() => undefined);
  };
  const savePin = async () => {
    if (pin.length < 4) { setPinState("PIN must be at least 4 digits"); return; }
    const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const hash = await sha256Hex(salt + pin);
    try { localStorage.setItem(PIN_KEY, JSON.stringify({ salt, hash })); } catch { /* noop */ }
    setPin(""); setPinState("PIN set — DroidLink will ask for it on startup");
  };
  const removePin = () => {
    try { localStorage.removeItem(PIN_KEY); sessionStorage.removeItem("droidlink.unlocked"); } catch { /* noop */ }
    setPinState("PIN removed");
  };

  return (
    <div>
      <h1 className="text-xl font-semibold">Settings</h1>
      <div className="grid gap-4 mt-5 max-w-2xl">
        <div className="card p-5 text-sm space-y-3">
          <div className="flex justify-between"><span style={{ color: "var(--color-dim)" }}>DroidLink version</span><span>{version || "0.1.0 (beta)"}</span></div>
          <div className="flex justify-between"><span style={{ color: "var(--color-dim)" }}>ADB path</span><span className="font-mono text-xs">{adb.path ?? "not found"}</span></div>
          <div className="flex justify-between"><span style={{ color: "var(--color-dim)" }}>ADB path override</span><span className="font-mono text-xs">DROIDLINK_ADB_PATH env var</span></div>
        </div>

        <div className="card p-5">
          <div className="font-medium flex items-center gap-2"><Lock size={16} /> App PIN lock</div>
          <p className="text-xs mt-1" style={{ color: "var(--color-dim)" }}>
            {hasPin ? "A PIN is set — DroidLink asks for it every time it starts. Stored only as a salted hash on this PC." : "Set a PIN so nobody can open DroidLink on this laptop and jump into your phone. Stored only as a salted hash on this PC."}
          </p>
          <div className="flex gap-2 mt-3">
            <input className="btn font-mono text-left" type="password" inputMode="numeric" maxLength={12} placeholder="New PIN (4+ digits)" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
            <button className="btn btn-primary" disabled={pin.length < 4} onClick={() => void savePin()}>Set PIN</button>
            {hasPin && <button className="btn" onClick={removePin}>Remove PIN</button>}
          </div>
          {pinState && <p className="text-xs mt-2" style={{ color: "var(--color-ok)" }}>{pinState}</p>}
        </div>

        <div className="card p-5">
          <div className="font-medium flex items-center gap-2"><ShieldCheck size={16} /> Sensitive apps shield</div>
          <p className="text-xs mt-1" style={{ color: "var(--color-dim)" }}>
            When one of these apps is in front on the phone, DroidLink automatically blanks the mirror, pauses screen
            sharing to the phone, stops scrcpy, and ignores remote taps/keys — so PINs, passwords and payment screens
            are never visible or reachable remotely. Defaults cover payment/banking/wallet/password apps; add your own
            package names (comma separated) below.
          </p>
          <textarea className="btn w-full text-left font-mono text-xs mt-3" style={{ cursor: "text", minHeight: 70 }}
            placeholder="e.g. com.phonepe.app, net.one97.paytm (leave empty for defaults only)"
            value={sensitiveText} onChange={(e) => setSensitiveText(e.target.value)} />
          <button className="btn btn-primary mt-2" onClick={saveSensitive}>Save protected apps list</button>
        </div>

        <p className="text-xs" style={{ color: "var(--color-dim)" }}>
          Security model: the renderer has no Node access (context isolation on, strict CSP). Every bridge call is
          allowlisted in the preload script and validated in the main process — see docs/SECURITY.md. This PIN is a
          convenience lock for this PC, not encryption; keep your Windows account password strong too.
        </p>
      </div>
    </div>
  );
}
