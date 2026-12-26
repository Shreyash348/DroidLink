import { useEffect, useState } from "react";
import { Bell, ClipboardPaste, History as HistoryIcon, Puzzle, RefreshCw, Send } from "lucide-react";
import { useStore } from "../stores/devices";
import type { ParsedNotification, TransferRecord } from "../../preload/index.js";

function useDevice() {
  const devices = useStore((s) => s.devices);
  return devices.find((d) => d.state === "device");
}

export function ClipboardPage() {
  const device = useDevice();
  const [linkConnected, setLinkConnected] = useState(false);
  useEffect(() => {
    void window.droidlink?.linkStatus().then((s) => setLinkConnected(s.connected)).catch(() => undefined);
    return window.droidlink?.onLinkChanged((s) => setLinkConnected(s.connected));
  }, []);
  const sendToPhoneClipboard = async () => {
    try {
      await window.droidlink?.linkSendClipboard(pcText);
      push("Sent Windows clipboard text to phone clipboard (link)");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const [pcText, setPcText] = useState("");
  const [sendText, setSendText] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const push = (s: string) => setLog((l) => [s, ...l].slice(0, 8));

  const readPc = async () => { try { setPcText(await window.droidlink?.clipboardRead() ?? ""); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } };
  const writePc = async () => { try { await window.droidlink?.clipboardWrite(pcText); push(`Copied to Windows clipboard (${pcText.length} chars)`); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } };
  const typeToPhone = async () => {
    if (!device) return;
    try { await window.droidlink?.controlText(device.serial, sendText); push(`Typed into phone: “${sendText.slice(0, 40)}”`); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div>
      <h1 className="text-xl font-semibold flex items-center gap-2"><ClipboardPaste size={20} /> Clipboard</h1>
      <p className="text-sm mt-1 max-w-2xl" style={{ color: "var(--color-dim)" }}>
        Windows clipboard access is live (read/write via the app). Sending text to the phone types it into the
        focused field via ADB <span className="font-mono text-xs">input text</span>. Reading the phone's clipboard
        is blocked on this device (ColorOS has no <span className="font-mono text-xs">cmd clipboard</span>) — that
        direction arrives with the Android-app data channel in Phase 8. Nothing is collected without you pressing a button.
      </p>
      <div className="grid gap-4 mt-5 max-w-3xl md:grid-cols-2">
        <div className="card p-4">
          <div className="text-sm font-medium mb-2">Windows clipboard</div>
          <textarea className="btn w-full text-left" style={{ cursor: "text", minHeight: 90 }} value={pcText} onChange={(e) => setPcText(e.target.value)} placeholder="Read it, edit it, or paste your own text…" />
          <div className="flex gap-2 mt-2 flex-wrap">
            <button className="btn" onClick={() => void readPc()}><RefreshCw size={13} /> Read</button>
            <button className="btn" onClick={() => void writePc()}><ClipboardPaste size={13} /> Write</button>
            <button className="btn" disabled={!linkConnected || !pcText} onClick={() => void sendToPhoneClipboard()}><Send size={13} /> Send to phone clipboard</button>
          </div>
          <p className="text-[11px] mt-2" style={{ color: "var(--color-dim)" }}>
            {linkConnected ? "Phone app link connected — clipboard syncs both ways (phone: “Copy phone clipboard → laptop” in its Screen tab)." : "Connect the Phone App Link (Connection Manager) to sync clipboard with the phone app."}
          </p>
        </div>
        <div className="card p-4">
          <div className="text-sm font-medium mb-2">Send text to phone {device ? `(${device.model})` : "(no device)"}</div>
          <textarea className="btn w-full text-left" style={{ cursor: "text", minHeight: 90 }} value={sendText} onChange={(e) => setSendText(e.target.value)} placeholder="Will be typed into the focused field on the phone…" />
          <button className="btn btn-primary mt-2" disabled={!device || !sendText} onClick={() => void typeToPhone()}><Send size={13} /> Type into phone</button>
          <p className="text-[11px] mt-2" style={{ color: "var(--color-dim)" }}>Tip: read the Windows clipboard first, then type it into the phone here.</p>
        </div>
      </div>
      {err && <p className="text-xs mt-3" style={{ color: "var(--color-bad)" }}>{err}</p>}
      {log.length > 0 && (
        <div className="card p-4 mt-4 max-w-3xl">
          <div className="text-sm font-medium mb-1">Activity</div>
          {log.map((l, i) => <div key={i} className="text-xs py-0.5" style={{ color: "var(--color-dim)" }}>{l}</div>)}
        </div>
      )}
    </div>
  );
}

export function NotificationsPage() {
  const device = useDevice();
  const [items, setItems] = useState<ParsedNotification[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const refresh = async () => {
    if (!device) return;
    setLoading(true); setErr(null);
    try { setItems(await window.droidlink?.notificationsList(device.serial) ?? []); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  };
  return (
    <div>
      <h1 className="text-xl font-semibold flex items-center gap-2"><Bell size={20} /> Notifications</h1>
      <p className="text-sm mt-1 max-w-2xl" style={{ color: "var(--color-dim)" }}>
        Active phone notifications read on demand via <span className="font-mono text-xs">dumpsys notification</span> —
        only when you press Refresh, and only what Android exposes to the shell (sensitive content stays redacted by the OS).
      </p>
      <button className="btn btn-primary mt-4" disabled={!device || loading} onClick={() => void refresh()}><RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh now</button>
      {err && <p className="text-xs mt-3" style={{ color: "var(--color-bad)" }}>{err}</p>}
      <div className="grid gap-3 mt-4 max-w-3xl">
        {items.map((n, i) => (
          <div key={i} className="card p-3.5">
            <div className="flex justify-between gap-3">
              <span className="font-medium text-sm">{n.title || "(no title)"}</span>
              <span className="text-[11px] font-mono" style={{ color: "var(--color-dim)" }}>{n.pkg}</span>
            </div>
            {n.text && <p className="text-sm mt-1" style={{ color: "#c3cedd" }}>{n.text}</p>}
          </div>
        ))}
        {items.length === 0 && device && <p className="text-sm" style={{ color: "var(--color-dim)" }}>Press Refresh to load the phone's current notifications.</p>}
        {!device && <p className="text-sm" style={{ color: "var(--color-dim)" }}>Connect a device first.</p>}
      </div>
    </div>
  );
}

function AppTile({ label, pkg, serial, selected, onClick, onIcon }: {
  label: string; pkg: string; serial?: string; selected: boolean; onClick(): void; onIcon(pkg: string, b64: string): void;
}) {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    if (!serial) return;
    let cancelled = false;
    void window.droidlink?.appsIcon(serial, pkg).then((b64) => {
      if (!cancelled && b64) { setIcon(b64); onIcon(pkg, b64); }
    }).catch(() => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serial, pkg]);
  const initials = label.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  let hash = 0;
  for (const ch of pkg) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return (
    <button
      className="flex flex-col items-center gap-1.5 p-3 rounded-xl text-center transition-all hover:bg-[#151d2a]"
      style={{ background: selected ? "#182238" : "transparent", border: selected ? "1px solid #26395e" : "1px solid transparent", cursor: "pointer" }}
      onClick={onClick} title={pkg}
    >
      {icon ? (
        <img src={`data:image/png;base64,${icon}`} alt={label} className="shadow-lg" style={{ width: 52, height: 52, borderRadius: 14, objectFit: "cover" }} draggable={false} />
      ) : (
        <span
          className="flex items-center justify-center font-bold text-white shadow-lg"
          style={{ width: 52, height: 52, borderRadius: 14, fontSize: initials.length > 1 ? 19 : 24, background: `linear-gradient(135deg, hsl(${hue} 70% 52%), hsl(${(hue + 40) % 360} 75% 42%))` }}
        >
          {initials}
        </span>
      )}
      <span className="text-xs font-medium leading-tight" style={{ maxWidth: 92, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{label}</span>
    </button>
  );
}

export function AppsPage() {
  const device = useDevice();
  const [apps, setApps] = useState<Array<{ pkg: string; label: string; realLabel?: boolean }>>([]);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<{ pkg: string; label: string } | null>(null);
  const [info, setInfo] = useState<{ versionName?: string; versionCode?: number; apkPath?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!device) return;
    setLoading(true); setErr(null);
    try { setApps(await window.droidlink?.appsDetailed(device.serial) ?? []); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (device) void load(); /* eslint-disable-next-line */ }, [device?.serial]);

  const open = async (app: { pkg: string; label: string }) => {
    if (!device) return;
    setSelected(app); setInfo(null); setMsg(null);
    try { setInfo(await window.droidlink?.appInfo(device.serial, app.pkg) ?? null); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const launch = async () => {
    if (!device || !selected) return;
    setErr(null); setMsg(null);
    try {
      const r = await window.droidlink?.appsOpen(device.serial, selected.pkg);
      setMsg(r ? `Opening ${selected.label}… (${r.opened})` : "opened");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  const q = query.trim().toLowerCase();
  const filtered = apps.filter((a) => !q || a.label.toLowerCase().includes(q) || a.pkg.toLowerCase().includes(q));
  return (
    <div>
      <h1 className="text-xl font-semibold flex items-center gap-2"><Puzzle size={20} /> Applications</h1>
      <p className="text-sm mt-1" style={{ color: "var(--color-dim)" }}>
        App-drawer style list on {device ? device.model : "—"}: real launcher icons + names from the phone
        (tap an icon for details, then Open). The exact package is shown in the details panel.
      </p>
      <div className="flex gap-2 mt-4">
        <input className="btn flex-1 max-w-sm text-left" style={{ cursor: "text" }} placeholder="Search by app name…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="btn" disabled={!device || loading} onClick={() => void load()}><RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Reload ({apps.length})</button>
      </div>
      {err && <p className="text-xs mt-3" style={{ color: "var(--color-bad)" }}>{err}</p>}
      {msg && <p className="text-xs mt-3" style={{ color: "var(--color-ok)" }}>{msg}</p>}
      <div className="grid gap-4 mt-4" style={{ gridTemplateColumns: "1fr 320px" }}>
        <div className="card p-3 overflow-y-auto" style={{ maxHeight: 560 }}>
          {filtered.length > 0 ? (
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(104px,1fr))" }}>
              {filtered.map((a) => (
                <AppTile key={a.pkg} label={a.label} pkg={a.pkg} serial={device?.serial} selected={selected?.pkg === a.pkg}
                  onClick={() => void open(a)} onIcon={(pkg, b64) => setIcons((m) => (m[pkg] ? m : { ...m, [pkg]: b64 }))} />
              ))}
            </div>
          ) : (
            <p className="text-xs p-2" style={{ color: "var(--color-dim)" }}>{device ? "Loading / no matches…" : "Connect a device first."}</p>
          )}
        </div>
        <div className="card p-5 h-fit">
          {selected ? (
            <>
              <div className="flex items-center gap-3">
                {icons[selected.pkg] ? (
                  <img src={`data:image/png;base64,${icons[selected.pkg]}`} alt={selected.label} style={{ width: 48, height: 48, borderRadius: 12, objectFit: "cover" }} draggable={false} />
                ) : (
                  <span className="flex items-center justify-center font-bold text-white" style={{ width: 48, height: 48, borderRadius: 12, fontSize: 19, background: "linear-gradient(135deg,var(--color-accent),var(--color-accent2))" }}>
                    {selected.label.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("")}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="font-semibold">{selected.label}</div>
                  <div className="text-[11px] font-mono break-all" style={{ color: "var(--color-dim)" }}>{selected.pkg}</div>
                </div>
              </div>
              {info ? (
                <div className="text-sm mt-3 space-y-1.5">
                  <div>Version: <b>{info.versionName ?? "—"}</b>{info.versionCode ? ` (code ${info.versionCode})` : ""}</div>
                  <div className="text-xs break-all" style={{ color: "var(--color-dim)" }}>codePath: {info.apkPath ?? "—"}</div>
                </div>
              ) : <p className="text-sm mt-2" style={{ color: "var(--color-dim)" }}>Reading version…</p>}
              <button className="btn btn-primary mt-4" disabled={!device} onClick={() => void launch()}>Open app on phone</button>
              <p className="text-xs pt-2" style={{ color: "var(--color-dim)" }}>Install/remove happens only through Android's own flows or authorized ADB ops — DroidLink never silently installs.</p>
            </>
          ) : <p className="text-sm" style={{ color: "var(--color-dim)" }}>Tap an app icon to see its details and open it on the phone.</p>}
        </div>
      </div>
    </div>
  );
}

export function HistoryPage() {
  const [history, setHistory] = useState<TransferRecord[]>([]);
  useEffect(() => {
    void window.droidlink?.transferHistory().then(setHistory).catch(() => undefined);
    return window.droidlink?.onTransferChanged(setHistory);
  }, []);
  return (
    <div>
      <h1 className="text-xl font-semibold flex items-center gap-2"><HistoryIcon size={20} /> Transfer History</h1>
      <p className="text-sm mt-1" style={{ color: "var(--color-dim)" }}>Every upload/download in this app session. Your files are never stored on the DroidLink server.</p>
      <div className="card p-4 mt-4 max-w-3xl">
        {history.length === 0 && <p className="text-sm" style={{ color: "var(--color-dim)" }}>No transfers yet — use the File Manager.</p>}
        {history.map((r) => (
          <div key={r.id} className="py-2" style={{ borderBottom: "1px solid var(--color-line)" }}>
            <div className="flex justify-between text-sm">
              <span>{r.direction === "upload" ? "↑ Upload" : "↓ Download"} · {r.fileName}</span>
              <span style={{ color: r.state === "complete" ? "var(--color-ok)" : r.state === "failed" || r.state === "cancelled" ? "var(--color-bad)" : "var(--color-warn)" }}>{r.state}</span>
            </div>
            <div className="text-[11px] mt-0.5 break-all" style={{ color: "var(--color-dim)" }}>{r.source} → {r.dest} · {r.startedAt.slice(0, 19).replace("T", " ")}{r.error ? ` · ${r.error}` : ""}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
