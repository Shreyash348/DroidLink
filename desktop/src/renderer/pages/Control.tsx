import { useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Delete, Home, Keyboard, MousePointer2, Square } from "lucide-react";
import { useStore } from "../stores/devices";
import type { ControlKey } from "../../preload/index.js";

const KEYS: Array<{ key: ControlKey; label: string }> = [
  { key: "HOME", label: "Home" }, { key: "BACK", label: "Back" }, { key: "RECENTS", label: "Recents" },
  { key: "ENTER", label: "Enter" }, { key: "ESCAPE", label: "Escape" }, { key: "TAB", label: "Tab" },
  { key: "DELETE", label: "Delete" }, { key: "VOLUME_UP", label: "Volume +" }, { key: "VOLUME_DOWN", label: "Volume −" },
];

export function ControlPage() {
  const devices = useStore((s) => s.devices);
  const device = devices.find((d) => d.state === "device");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const downAt = useRef<{ x: number; y: number; t: number } | null>(null);
  const size = device?.screenWidth && device?.screenHeight ? { width: device.screenWidth, height: device.screenHeight } : undefined;

  const run = async (fn: () => Promise<unknown> | undefined, ok: string) => {
    if (!device) return;
    setErr(null);
    try { await fn(); setMsg(ok); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setMsg(null); }
  };
  const norm = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  if (!device) {
    return (
      <div>
        <h1 className="text-xl font-semibold">Remote Control</h1>
        <div className="card p-6 mt-5 max-w-2xl text-sm" style={{ color: "var(--color-dim)" }}>
          No authorized device — connect via USB on the Dashboard. Control uses the ADB input provider
          (works for USB/Wi-Fi debugging sessions; it cannot bypass lockscreens or secure screens).
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-xl font-semibold flex items-center gap-2"><MousePointer2 size={20} /> Remote Control</h1>
      <p className="text-sm mt-1" style={{ color: "var(--color-dim)" }}>
        ADB input provider · {device.model} · tap/click or drag on the pad — coordinates are normalised and mapped to the phone screen ({size ? `${size.width}×${size.height}` : "auto"}).
      </p>
      <div className="flex gap-5 mt-5 items-start flex-wrap">
        <div>
          <div
            className="rounded-2xl border select-none touch-none cursor-crosshair"
            style={{ width: 210, aspectRatio: size ? `${size.width} / ${size.height}` : "9 / 19.5", borderColor: "var(--color-line)", background: "linear-gradient(160deg,#141c2a,#0d1219)" }}
            onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); downAt.current = { ...norm(e), t: Date.now() }; }}
            onPointerUp={(e) => {
              const start = downAt.current; downAt.current = null;
              if (!start) return;
              const end = norm(e);
              const dist = Math.hypot(end.x - start.x, end.y - start.y);
              if (dist < 0.02) void run(() => window.droidlink?.controlTap(device.serial, end.x, end.y, size), `Tap at (${end.x.toFixed(2)}, ${end.y.toFixed(2)})`);
              else void run(() => window.droidlink?.controlSwipe(device.serial, start.x, start.y, end.x, end.y, Math.min(1500, Date.now() - start.t), size), "Swipe sent");
            }}
          >
            <div className="h-full flex items-end justify-center pb-3 text-[11px]" style={{ color: "var(--color-dim)" }}>tap / drag here</div>
          </div>
          <div className="flex justify-center gap-1.5 mt-3">
            <button className="btn" title="D-pad up" onClick={() => void run(() => window.droidlink?.controlKey(device.serial, "DPAD_UP"), "DPAD_UP")}><ChevronUp size={15} /></button>
          </div>
          <div className="flex justify-center gap-1.5">
            <button className="btn" title="D-pad left" onClick={() => void run(() => window.droidlink?.controlKey(device.serial, "DPAD_LEFT"), "DPAD_LEFT")}><ChevronLeft size={15} /></button>
            <button className="btn" title="D-pad center" onClick={() => void run(() => window.droidlink?.controlKey(device.serial, "DPAD_CENTER"), "DPAD_CENTER")}><MousePointer2 size={14} /></button>
            <button className="btn" title="D-pad right" onClick={() => void run(() => window.droidlink?.controlKey(device.serial, "DPAD_RIGHT"), "DPAD_RIGHT")}><ChevronRight size={15} /></button>
          </div>
          <div className="flex justify-center gap-1.5">
            <button className="btn" title="D-pad down" onClick={() => void run(() => window.droidlink?.controlKey(device.serial, "DPAD_DOWN"), "DPAD_DOWN")}><ChevronDown size={15} /></button>
          </div>
        </div>

        <div className="card p-4 max-w-md w-full">
          <div className="text-sm font-medium mb-2 flex items-center gap-2"><Home size={14} /> Navigation & keys</div>
          <div className="flex flex-wrap gap-2">
            {KEYS.map(({ key, label }) => (
              <button key={key} className="btn" onClick={() => void run(() => window.droidlink?.controlKey(device.serial, key), `${key} sent`)}>{label}</button>
            ))}
          </div>
          <div className="text-sm font-medium mt-5 mb-2 flex items-center gap-2"><Keyboard size={14} /> Type text <span className="text-xs font-normal" style={{ color: "var(--color-dim)" }}>(into the focused field)</span></div>
          <div className="flex gap-2">
            <input className="btn flex-1 text-left" style={{ cursor: "text" }} value={text} onChange={(e) => setText(e.target.value)}
              placeholder="Letters, digits and common punctuation"
              onKeyDown={(e) => { if (e.key === "Enter" && text) void run(async () => { await window.droidlink?.controlText(device.serial, text); }, "Text typed"); }} />
            <button className="btn btn-primary" disabled={!text} onClick={() => void run(async () => { await window.droidlink?.controlText(device.serial, text); }, "Text typed")}>Send <Delete size={13} className="hidden" /></button>
          </div>
          <p className="text-xs mt-3" style={{ color: "var(--color-dim)" }}>
            <Square size={10} className="inline mr-1" />
            Honest limits: ADB input cannot dismiss lockscreen/biometric prompts, pay screens, or type into secure fields. The Accessibility provider (Android app, opt-in) covers tap/swipe when ADB is unavailable.
          </p>
          {msg && <p className="text-xs mt-2" style={{ color: "var(--color-ok)" }}>{msg}</p>}
          {err && <p className="text-xs mt-2" style={{ color: "var(--color-bad)" }}>{err}</p>}
        </div>
      </div>
    </div>
  );
}
