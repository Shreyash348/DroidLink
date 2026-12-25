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
          <div className="flex gap-2 mt-2">
            <button className="btn" onClick={() => void readPc()}><RefreshCw size={13} /> Read</button>
            <button className="btn" onClick={() => void writePc()}><ClipboardPaste size={13} /> Write</button>
          </div>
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

export function AppsPage() {
  const device = useDevice();
  const [apps, setApps] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [info, setInfo] = useState<{ versionName?: string; versionCode?: number; apkPath?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!device) return;
    setLoading(true); setErr(null);
    try { setApps(await window.droidlink?.appsList(device.serial) ?? []); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (device) void load(); /* eslint-disable-next-line */ }, [device?.serial]);

  const open = async (pkg: string) => {
    if (!device) return;
    setSelected(pkg); setInfo(null);
    try { setInfo(await window.droidlink?.appInfo(device.serial, pkg) ?? null); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  const filtered = apps.filter((a) => a.includes(query.toLowerCase()));
  return (
    <div>
      <h1 className="text-xl font-semibold flex items-center gap-2"><Puzzle size={20} /> Applications</h1>
      <p className="text-sm mt-1" style={{ color: "var(--color-dim)" }}>
        User-installed apps on {device ? device.model : "—"} via <span className="font-mono text-xs">pm list packages -3</span> (Android package-visibility rules respected; click one for its version).
      </p>
      <div className="flex gap-2 mt-4">
        <input className="btn flex-1 max-w-sm text-left" style={{ cursor: "text" }} placeholder="Search packages…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="btn" disabled={!device || loading} onClick={() => void load()}><RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Reload ({apps.length})</button>
      </div>
      {err && <p className="text-xs mt-3" style={{ color: "var(--color-bad)" }}>{err}</p>}
      <div className="grid gap-4 mt-4" style={{ gridTemplateColumns: "340px 1fr" }}>
        <div className="card p-2 overflow-y-auto" style={{ maxHeight: 520 }}>
          {filtered.map((a) => (
            <div key={a} className="px-2.5 py-[6px] rounded-md cursor-pointer text-[13px] font-mono truncate"
              style={{ background: selected === a ? "#182238" : "transparent" }} onClick={() => void open(a)}>{a}</div>
          ))}
          {filtered.length === 0 && <p className="text-xs p-2" style={{ color: "var(--color-dim)" }}>{device ? "Loading / no matches…" : "Connect a device first."}</p>}
        </div>
        <div className="card p-5 h-fit">
          {selected ? (
            <>
              <div className="font-semibold font-mono text-sm break-all">{selected}</div>
              {info ? (
                <div className="text-sm mt-3 space-y-1.5">
                  <div>Version: <b>{info.versionName ?? "—"}</b>{info.versionCode ? ` (code ${info.versionCode})` : ""}</div>
                  <div className="text-xs break-all" style={{ color: "var(--color-dim)" }}>codePath: {info.apkPath ?? "—"}</div>
                  <p className="text-xs pt-1" style={{ color: "var(--color-dim)" }}>Install/remove happens only through Android's own flows or authorized ADB ops — DroidLink never silently installs.</p>
                </div>
              ) : <p className="text-sm mt-2" style={{ color: "var(--color-dim)" }}>Reading version…</p>}
            </>
          ) : <p className="text-sm" style={{ color: "var(--color-dim)" }}>Select an app to see its version.</p>}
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
