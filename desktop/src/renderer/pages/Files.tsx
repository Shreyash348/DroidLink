import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Folder, FolderPlus, File as FileIcon, Pencil, RefreshCw, Trash2, Upload } from "lucide-react";
import { useStore, fmtBytes } from "../stores/devices";
import type { FileEntry, TransferRecord } from "../../preload/index.js";

function EntryRow({ e, selected, onOpen, onSelect }: { e: FileEntry; selected: boolean; onOpen(): void; onSelect(): void }) {
  return (
    <div
      className="flex items-center gap-2 px-2.5 py-[5px] rounded-md cursor-pointer text-[13px]"
      style={{ background: selected ? "#182238" : "transparent" }}
      onClick={onSelect} onDoubleClick={onOpen}
    >
      {e.isDir ? <Folder size={15} style={{ color: "#fbbf24", flexShrink: 0 }} /> : <FileIcon size={15} style={{ color: "var(--color-dim)", flexShrink: 0 }} />}
      <span className="flex-1 truncate">{e.name}</span>
      <span className="text-[11px]" style={{ color: "var(--color-dim)" }}>{e.isDir ? "" : fmtBytes(e.size)}</span>
      <span className="text-[11px] hidden xl:block" style={{ color: "var(--color-dim)" }}>{e.modified ?? ""}</span>
    </div>
  );
}

export function FilesPage() {
  const devices = useStore((s) => s.devices);
  const device = devices.find((d) => d.state === "device");
  const [localPath, setLocalPath] = useState("");
  const [phonePath, setPhonePath] = useState("/sdcard");
  const [localEntries, setLocalEntries] = useState<FileEntry[]>([]);
  const [phoneEntries, setPhoneEntries] = useState<FileEntry[]>([]);
  const [selLocal, setSelLocal] = useState<FileEntry | null>(null);
  const [selPhone, setSelPhone] = useState<FileEntry | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const [history, setHistory] = useState<TransferRecord[]>([]);

  const loadLocal = async (p: string) => { try { setLocalEntries(await window.droidlink?.listLocal(p) ?? []); setErr(null); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } };
  const loadPhone = async (p: string) => {
    if (!device) return;
    try { setPhoneEntries(await window.droidlink?.listPhone(device.serial, p) ?? []); setPhonePath(p === "/sdcard" ? "/storage/self/primary" : p); setErr(null); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  useEffect(() => { void loadLocal(""); }, []);
  useEffect(() => { if (device) void loadPhone("/sdcard"); /* eslint-disable-next-line */ }, [device?.serial]);
  useEffect(() => {
    void window.droidlink?.transferHistory().then(setHistory).catch(() => undefined);
    return window.droidlink?.onTransferChanged(setHistory);
  }, []);

  const parent = (p: string, sep: string) => {
    const parts = p.split(sep).filter(Boolean);
    parts.pop();
    return sep + parts.join(sep) || sep;
  };
  const joinPhone = (base: string, name: string) => (base.endsWith("/") ? base + name : `${base}/${name}`);

  const download = async () => {
    if (!device || !selPhone || selPhone.isDir) return;
    setBusy(true); setErr(null);
    try {
      const dest = (localPath || "").replace(/[\\/]+$/, "") + "\\" + selPhone.name;
      const rec = await window.droidlink?.transferDownload(device.serial, selPhone.path, dest || selPhone.name);
      if (rec) setHistory(await window.droidlink?.transferHistory() ?? []);
      void loadLocal(localPath);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const upload = async () => {
    if (!device) return;
    setBusy(true); setErr(null);
    try {
      const picked = await window.droidlink?.pickFiles() ?? [];
      for (const f of picked) await window.droidlink?.transferUpload(device.serial, f, phonePath);
      setHistory(await window.droidlink?.transferHistory() ?? []);
      void loadPhone(phonePath);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <div>
      <h1 className="text-xl font-semibold">File Manager</h1>
      <p className="text-sm mt-1" style={{ color: "var(--color-dim)" }}>
        Left: this laptop · Right: {device ? `${device.model} (${device.connectionType === "usb" ? "USB" : "Wi-Fi"} via ADB)` : "no device"}.
        Phone access is scoped to /sdcard and /storage (Android scoped storage) — double-click a folder to open it.
      </p>
      {err && <div className="card p-3 mt-3 text-xs" style={{ borderColor: "#5b3a2a", color: "#fca5a5" }}>{err}</div>}

      <div className="grid gap-4 mt-4" style={{ gridTemplateColumns: "1fr auto 1fr" }}>
        {/* Local panel */}
        <div className="card p-3 min-w-0">
          <div className="flex gap-1.5 items-center">
            <input className="btn flex-1 text-left font-mono text-xs" style={{ cursor: "text" }} value={localPath}
              placeholder="C:\Users\you (folder)"
              onChange={(e) => setLocalPath(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void loadLocal(localPath); }} />
            <button className="btn" title="Up" onClick={() => { const p = parent(localPath, "\\"); setLocalPath(p); void loadLocal(p); }}>↑</button>
            <button className="btn" onClick={() => void loadLocal(localPath)}><RefreshCw size={13} /></button>
          </div>
          <div className="mt-2 overflow-y-auto" style={{ maxHeight: 380 }}>
            {localEntries.map((e) => (
              <EntryRow key={e.path} e={e} selected={selLocal?.path === e.path} onSelect={() => setSelLocal(e)}
                onOpen={() => { if (e.isDir) { setLocalPath(e.path); void loadLocal(e.path); } }} />
            ))}
            {localEntries.length === 0 && <p className="text-xs p-2" style={{ color: "var(--color-dim)" }}>No entries (press Enter in the path box to load your home folder).</p>}
          </div>
          <div className="text-[11px] mt-2" style={{ color: "var(--color-dim)" }}>{selLocal ? `Selected: ${selLocal.name}` : "Click to select a file, double-click a folder"}</div>
        </div>

        {/* Transfer buttons */}
        <div className="flex flex-col justify-center gap-2">
          <button className="btn btn-primary" disabled={!selPhone || selPhone.isDir || busy} onClick={() => void download()}><ArrowDownToLine size={14} /> Download</button>
          <button className="btn" disabled={!device || busy} onClick={() => void upload()}><ArrowUpFromLine size={14} /> Upload…</button>
          <button className="btn" disabled={!selLocal || !device || selLocal.isDir || busy} onClick={async () => {
            const d = device, s = selLocal;
            if (!d || !s) return;
            setBusy(true);
            try { await window.droidlink?.transferUpload(d.serial, s.path, phonePath); setHistory(await window.droidlink?.transferHistory() ?? []); void loadPhone(phonePath); }
            catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
          }}><Upload size={13} /> Send selected →</button>
        </div>

        {/* Phone panel */}
        <div className="card p-3 min-w-0">
          <div className="flex gap-1.5 items-center">
            <input className="btn flex-1 text-left font-mono text-xs" style={{ cursor: "text" }} value={phonePath}
              onChange={(e) => setPhonePath(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void loadPhone(phonePath); }} />
            <button className="btn" title="Up" onClick={() => void loadPhone(parent(phonePath, "/"))}>↑</button>
            <button className="btn" onClick={() => void loadPhone(phonePath)}><RefreshCw size={13} /></button>
          </div>
          <div className="mt-2 overflow-y-auto" style={{ maxHeight: 380 }}>
            {phoneEntries.map((e) => (
              <EntryRow key={e.path} e={e} selected={selPhone?.path === e.path} onSelect={() => setSelPhone(e)}
                onOpen={() => { if (e.isDir) void loadPhone(e.path); }} />
            ))}
            {!device && <p className="text-xs p-2" style={{ color: "var(--color-dim)" }}>Connect a device first.</p>}
            {device && phoneEntries.length === 0 && <p className="text-xs p-2" style={{ color: "var(--color-dim)" }}>Empty folder.</p>}
          </div>
          <div className="flex gap-1.5 mt-2 items-center flex-wrap">
            <input className="btn flex-1 text-left text-xs" style={{ cursor: "text", minWidth: 120 }} placeholder="New folder / rename to…" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button className="btn" disabled={!device || !newName} title="Create folder" onClick={async () => { try { await window.droidlink?.phoneMkdir(device!.serial, joinPhone(phonePath, newName)); setNewName(""); void loadPhone(phonePath); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }}><FolderPlus size={13} /></button>
            <button className="btn" disabled={!device || !selPhone || !newName} title="Rename selected" onClick={async () => { const d = device, s = selPhone; if (!d || !s) return; try { await window.droidlink?.phoneRename(d.serial, s.path, joinPhone(phonePath, newName)); setNewName(""); void loadPhone(phonePath); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }}><Pencil size={13} /></button>
            <button className="btn" disabled={!device || !selPhone} title="Delete selected (recursive)" onClick={async () => { const d = device, s = selPhone; if (!d || !s) return; try { await window.droidlink?.phoneDelete(d.serial, s.path); setSelPhone(null); void loadPhone(phonePath); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }}><Trash2 size={13} /></button>
          </div>
        </div>
      </div>

      {history.length > 0 && (
        <div className="card p-4 mt-4">
          <div className="text-sm font-medium mb-2">Transfers this session</div>
          {history.slice(0, 6).map((r) => (
            <div key={r.id} className="flex justify-between text-xs py-1" style={{ borderBottom: "1px solid var(--color-line)" }}>
              <span>{r.direction === "upload" ? "↑" : "↓"} {r.fileName}</span>
              <span style={{ color: r.state === "complete" ? "var(--color-ok)" : r.state === "failed" || r.state === "cancelled" ? "var(--color-bad)" : "var(--color-warn)" }}>{r.state}{r.error ? ` — ${r.error}` : ""}</span>
            </div>
          ))}
        </div>
      )}
      {busy && <p className="text-xs mt-3" style={{ color: "var(--color-dim)" }}>Transfer running… (large files take a while over USB; state updates when adb finishes)</p>}
    </div>
  );
}
