import { useState } from "react";
import { Cable, RefreshCw, Unplug, Wifi } from "lucide-react";
import { useStore } from "../stores/devices";

export function ConnectionPage() {
  const { devices, adb, refresh } = useStore();
  const [wifiAddr, setWifiAddr] = useState<string | null>(null);
  const [pairAddr, setPairAddr] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usbDevice = devices.find((d) => d.state === "device" && d.connectionType === "usb");
  const anyDevice = devices.find((d) => d.state === "device");

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); void refresh(); }
  };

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
              : devices.map((d) => `${d.model} — ${d.state} (${d.connectionType})`).join(" · ")}
          </p>
          <button className="btn mt-3" onClick={() => void act(async () => { await window.droidlink?.restartAdb(); })}><RefreshCw size={14} /> Restart ADB server</button>
        </div>

        <div className="card p-5">
          <div className="flex items-center gap-3">
            <Wifi size={20} style={{ color: "var(--color-accent)" }} />
            <div>
              <div className="font-medium">Wi-Fi (ADB over TCP)</div>
              <div className="text-xs" style={{ color: "var(--color-dim)" }}>
                One-click: switches the USB-connected phone to adb-over-TCP on your LAN, then connects without the cable.
                (LAN only — this is never exposed to the public internet.)
              </div>
            </div>
          </div>
          <div className="flex gap-2 mt-3 flex-wrap items-center">
            <button className="btn btn-primary" disabled={!usbDevice || busy}
              onClick={() => void act(async () => {
                const r = await window.droidlink?.wifiConnect(usbDevice!.serial);
                if (!r) throw new Error("bridge unavailable");
                setWifiAddr(r.address);
                setMsg(`Connected over Wi-Fi at ${r.address}. You can unplug USB now — mirroring/files/control keep working.`);
              })}>Connect over Wi-Fi</button>
            <button className="btn" disabled={!wifiAddr || busy}
              onClick={() => void act(async () => {
                const r = await window.droidlink?.wifiDisconnect(wifiAddr!);
                if (!r) throw new Error("bridge unavailable");
                setMsg(r.message); setWifiAddr(null);
              })}><Unplug size={13} /> Disconnect Wi-Fi</button>
          </div>
          {wifiAddr && <p className="text-xs mt-2 font-mono" style={{ color: "var(--color-ok)" }}>{wifiAddr}</p>}

          <div className="mt-5" style={{ borderTop: "1px solid var(--color-line)", paddingTop: 14 }}>
            <div className="text-sm font-medium">Pair a new device (Wireless debugging)</div>
            <p className="text-xs mt-1" style={{ color: "var(--color-dim)" }}>
              On the phone: Developer options → Wireless debugging → “Pair device with code” shows an IP:port and 6-digit code. Enter them here:
            </p>
            <div className="flex gap-2 mt-2 flex-wrap">
              <input className="btn font-mono text-xs" style={{ cursor: "text" }} placeholder="192.168.0.100:37123" value={pairAddr} onChange={(e) => setPairAddr(e.target.value)} />
              <input className="btn font-mono text-xs" style={{ cursor: "text", width: 110 }} placeholder="6-digit code" maxLength={6} value={pairCode} onChange={(e) => setPairCode(e.target.value)} />
              <button className="btn" disabled={busy || !pairAddr || pairCode.length !== 6}
                onClick={() => void act(async () => {
                  const r = await window.droidlink?.wifiPair(pairAddr, pairCode);
                  if (!r) throw new Error("bridge unavailable");
                  setMsg(`Pairing result: ${r.message}`);
                })}>Pair</button>
            </div>
            {anyDevice?.connectionType === "wifi" && <p className="text-xs mt-2" style={{ color: "var(--color-ok)" }}>A device is currently connected over Wi-Fi. ✓</p>}
          </div>
        </div>

        <div className="card p-5">
          <div className="font-medium">Remote (Internet)</div>
          <div className="text-xs mt-1" style={{ color: "var(--color-dim)" }}>
            Signaling backend is live (`/ws/signaling`, JWT-authenticated, protocol-validated) with STUN/TURN config in
            docker-compose. Native Android WebRTC streaming (so mirroring works across networks without ADB/scrcpy)
            is the remaining Phase 8 step — the transport plumbing and protocol are in place and tested.
          </div>
        </div>

        {msg && <p className="text-sm" style={{ color: "var(--color-ok)" }}>{msg}</p>}
        {err && <p className="text-sm" style={{ color: "var(--color-bad)" }}>{err}</p>}
      </div>
    </div>
  );
}
