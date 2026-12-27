import { useEffect, useState } from "react";
import { Bluetooth as BtIcon, Cable, RefreshCw, Settings2, Smartphone as SmartphoneIcon, Unplug, Usb, Wifi } from "lucide-react";
import { useStore } from "../stores/devices";
import type { PhoneInterface } from "../../preload/index.js";

type BtStatus = { devices: Array<{ name: string; status: string }> };
type NetInfo = { adapters: Array<{ name: string; description: string }>; ips: Array<{ alias: string; ip: string }> };

function Card({ icon: Icon, title, desc, badge, children }: {
  icon: typeof Cable; title: string; desc: string; badge?: string; children?: React.ReactNode;
}) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Icon size={20} style={{ color: "var(--color-accent)" }} />
          <div>
            <div className="font-medium">{title}</div>
            <div className="text-xs" style={{ color: "var(--color-dim)" }}>{desc}</div>
          </div>
        </div>
        {badge && (
          <span className="flex items-center gap-1.5 text-xs shrink-0">
            <span className="dot" style={{ background: badge === "Connected" ? "var(--color-ok)" : "var(--color-dim)" }} />
            {badge}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

export function ConnectionPage() {
  const { devices, adb, refresh } = useStore();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ifs, setIfs] = useState<PhoneInterface[]>([]);
  const [bt, setBt] = useState<BtStatus | null>(null);
  const [net, setNet] = useState<NetInfo | null>(null);
  const [pairAddr, setPairAddr] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [linkIp, setLinkIp] = useState("");
  const [linkToken, setLinkToken] = useState("");
  const [linkServer, setLinkServer] = useState("http://192.168.0.100:8787");
  const [link, setLink] = useState<{ connected: boolean; transport: string; streaming: boolean; framesSent: number; error?: string } | null>(null);
  useEffect(() => {
    void window.droidlink?.linkStatus().then(setLink).catch(() => undefined);
    return window.droidlink?.onLinkChanged(setLink);
  }, []);

  const usbDevice = devices.find((d) => d.state === "device" && d.connectionType === "usb");
  const anyDevice = devices.find((d) => d.state === "device");
  const byKind = (k: PhoneInterface["kind"]) => ifs.find((i) => i.kind === k);
  const wifiConnected = devices.some((d) => d.state === "device" && d.connectionType === "wifi");

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); void refresh(); }
  };
  const loadIfaces = async () => {
    if (!anyDevice) return;
    try { setIfs(await window.droidlink?.connPhoneIps(anyDevice.serial) ?? []); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const loadBtNet = async () => {
    try {
      const [b, n] = await Promise.all([window.droidlink?.connBtStatus(), window.droidlink?.connNetInfo()]);
      if (b) setBt(b);
      if (n) setNet(n);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const [relayToken, setRelayToken] = useState("");
  const [savedWifiIp, setSavedWifiIp] = useState(() => { try { return localStorage.getItem("droidlink-wifi-ip") ?? ""; } catch { return ""; } });
  useEffect(() => { void loadIfaces(); void loadBtNet(); /* eslint-disable-next-line */ }, [anyDevice?.serial]);
  // Auto-detect transports appearing later (e.g. Bluetooth PAN joined in Windows settings)
  useEffect(() => {
    if (!anyDevice) return;
    const t = setInterval(() => { void loadIfaces(); void loadBtNet(); }, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyDevice?.serial]);
  useEffect(() => { if (anyDevice && ifs.length === 0) void loadIfaces(); /* eslint-disable-next-line */ }, [anyDevice?.serial]);

  const connectVia = (iface: PhoneInterface, label: string) => () => void act(async () => {
    const serial = usbDevice?.serial ?? anyDevice?.serial;
    if (!serial) throw new Error("no device to enable adb-TCP on (connect USB once first, or dial the mode from an existing Wi-Fi session)");
    const r = await window.droidlink?.connConnectTcp(serial, iface.ip);
    if (!r) throw new Error("bridge unavailable");
    if (iface.kind === "wifi") { try { localStorage.setItem("droidlink-wifi-ip", iface.ip); } catch { /* noop */ } setSavedWifiIp(iface.ip); }
    setMsg(`Connected via ${label} at ${r.address} — mirroring/files/control now run over ${label}.`);
  });

  // Enter in the pairing-code / IP boxes connects immediately (IP if typed, else USB).
  const connectByIpBtn = () => act(async () => {
    const r = await window.droidlink?.linkConnectTcp(linkIp.trim(), linkToken.trim());
    if (!r) throw new Error("bridge unavailable");
    setMsg("Phone app connected over LAN/tether/BT-PAN IP.");
  });
  const connectByUsbBtn = () => act(async () => {
    if (!usbDevice) throw new Error("No USB device detected — plug the cable in (debugging on), or type the phone IP and press Enter.");
    const r = await window.droidlink?.linkConnectTcp("127.0.0.1", linkToken.trim(), usbDevice.serial);
    if (!r) throw new Error("bridge unavailable");
    setMsg("Phone app connected over USB (adb forward).");
  });
  const submitLink = () => { if (linkIp.trim()) void connectByIpBtn(); else void connectByUsbBtn(); };
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); submitLink(); } };

  const rndisAdapter = net?.adapters.find((a) => /Remote NDIS|RNDIS/i.test(a.description));
  const btIf = byKind("bluetooth");

  return (
    <div>
      <h1 className="text-xl font-semibold">Connection Manager</h1>
      <p className="text-sm mt-1" style={{ color: "var(--color-dim)" }}>
        Four transports, one session: USB, USB tethering, Wi-Fi and Bluetooth. Tethering/wi-fi/BT all carry the same
        authenticated adb-over-TCP session — only the phone's IP/interface differs. LAN/PAN only, never public internet.
      </p>
      <div className="grid gap-4 mt-5 max-w-3xl">
        {/* USB */}
        <Card icon={Usb} title="USB (ADB)" desc={adb.path ?? "adb not found"}
          badge={usbDevice ? "Connected" : devices.length ? "Detected" : "Not connected"}>
          <p className="text-sm mt-3" style={{ color: "var(--color-dim)" }}>
            {devices.length === 0
              ? "No devices yet. Plug in a USB data cable with USB debugging enabled and tap Allow on the phone."
              : devices.map((d) => `${d.model} — ${d.state} (${d.connectionType})`).join(" · ")}
          </p>
          <button className="btn mt-3" disabled={busy} onClick={() => void act(async () => { await window.droidlink?.restartAdb(); })}><RefreshCw size={14} /> Restart ADB server</button>
        </Card>

        {/* USB tethering */}
        <Card icon={Cable} title="USB Tethering (rndis)" desc="Phone shares network over the USB cable; DroidLink connects to its tether IP"
          badge={byKind("usb-tether") ? "Tether active" : "Off"}>
          {byKind("usb-tether") ? (
            <>
              <p className="text-sm mt-3 font-mono text-xs" style={{ color: "var(--color-dim)" }}>
                Phone {byKind("usb-tether")!.iface} = {byKind("usb-tether")!.ip}
                {rndisAdapter ? ` · Windows adapter “${rndisAdapter.name}” up` : ""}
              </p>
              <button className="btn btn-primary mt-3" disabled={busy || !anyDevice} onClick={connectVia(byKind("usb-tether")!, "USB tethering")}>
                Connect over USB-tether IP
              </button>
            </>
          ) : (
            <p className="text-sm mt-3" style={{ color: "var(--color-dim)" }}>
              Turn on <b>USB tethering</b> on the phone (Settings → Portable hotspot → USB tethering), keep USB debugging on, then press Refresh interfaces.
            </p>
          )}
          <button className="btn mt-3 ml-2" disabled={!anyDevice || busy} onClick={() => void loadIfaces()}><RefreshCw size={13} /> Refresh interfaces</button>
        </Card>

        {/* Wi-Fi */}
        <Card icon={Wifi} title="Wi-Fi (adb over TCP)" desc="One-click: switch adbd to TCP on the LAN, then connect cable-free"
          badge={wifiConnected ? "Connected" : byKind("wifi") ? "Wi-Fi seen" : "Off"}>
          <div className="flex gap-2 mt-3 flex-wrap items-center">
            <button className="btn btn-primary" disabled={!byKind("wifi") || busy} onClick={byKind("wifi") ? connectVia(byKind("wifi")!, "Wi-Fi") : undefined}>
              Connect over Wi-Fi{byKind("wifi") ? ` (${byKind("wifi")!.ip})` : ""}
            </button>
            {savedWifiIp && (
              <button className="btn" disabled={busy}
                onClick={() => void act(async () => {
                  const r = await window.droidlink?.connConnectOnly(savedWifiIp);
                  if (!r) throw new Error("bridge unavailable");
                  setMsg(`Reconnected Wi-Fi at ${r.address}.`);
                })}>Reconnect saved Wi-Fi ({savedWifiIp})</button>
            )}
            <button className="btn" disabled={busy || !wifiConnected}
              onClick={() => void act(async () => {
                const addr = devices.find((d) => d.connectionType === "wifi")?.serial;
                if (addr) setMsg(await (await window.droidlink?.wifiDisconnect(addr))?.message ?? "");
              })}><Unplug size={13} /> Disconnect Wi-Fi</button>
          </div>
          <div className="mt-4" style={{ borderTop: "1px solid var(--color-line)", paddingTop: 12 }}>
            <div className="text-sm font-medium">Pair a new device (Wireless debugging)</div>
            <p className="text-xs mt-1" style={{ color: "var(--color-dim)" }}>
              Phone: Developer options → Wireless debugging → “Pair device with code” shows IP:port + 6-digit code.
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
          </div>
        </Card>

        {/* Bluetooth */}
        <Card icon={BtIcon} title="Bluetooth (PAN tethering)" desc="Phone shares network over Bluetooth PAN; DroidLink connects to its bnep IP"
          badge={btIf ? "PAN active" : bt ? "Bluetooth seen" : undefined}>
          <ol className="list-decimal ml-5 mt-3 space-y-1 text-sm" style={{ color: "#c3cedd" }}>
            <li>Open Bluetooth settings and pair this laptop with the phone (if not paired yet).</li>
            <li>On the phone, turn on <b>Bluetooth tethering</b> (Portable hotspot settings).</li>
            <li>Press <b>Refresh</b> — the phone's <span className="font-mono text-xs">bnep0</span> IP appears here, then connect.</li>
          </ol>
          <div className="flex gap-2 mt-3 flex-wrap">
            <button className="btn btn-primary" disabled={busy || !anyDevice} onClick={() => void act(async () => {
              const fresh = await window.droidlink?.connPhoneIps(anyDevice!.serial) ?? [];
              setIfs(fresh);
              const bt2 = fresh.find((i) => i.kind === "bluetooth");
              if (bt2) await connectVia(bt2, "Bluetooth PAN")();
              else {
                await window.droidlink?.connBtSettings();
                setMsg("Bluetooth settings opened — join the phone's Personal Area Network (Access Point), keep Bluetooth tethering ON, then this page auto-detects bt-pan within ~5 s. Press Connect over Bluetooth when it appears.");
              }
            })}><BtIcon size={13} /> Setup & connect Bluetooth</button>
            <button className="btn" disabled={busy} onClick={() => void act(async () => { await window.droidlink?.connBtSettings(); })}><Settings2 size={13} /> Open Bluetooth settings</button>
            <button className="btn" disabled={busy} onClick={() => void Promise.all([loadBtNet(), loadIfaces()])}><RefreshCw size={13} /> Refresh</button>
            {btIf && (
              <button className="btn btn-primary" disabled={busy || !anyDevice} onClick={connectVia(btIf, "Bluetooth PAN")}>
                Connect over Bluetooth ({btIf.ip})
              </button>
            )}
          </div>
          {bt && (
            <div className="text-xs mt-3 space-y-1" style={{ color: "var(--color-dim)" }}>
              {bt.devices.length === 0
                ? "No Bluetooth devices reported by Windows (radio may be off — check the settings above)."
                : bt.devices.slice(0, 8).map((d) => (
                    <div key={d.name} className="flex justify-between"><span>{d.name}</span><span>{d.status}</span></div>
                  ))}
              {net && net.ips.length > 0 && (
                <div className="pt-1 font-mono text-[11px]">
                  {net.ips.map((i) => `${i.alias} = ${i.ip}`).join(" · ")}
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Phone-app link (reverse direction: laptop screen/control on the phone) */}
        <Card icon={SmartphoneIcon} title="Phone App Link (pair once)" desc="Share this laptop's screen to the DroidLink phone app and receive its touch/keyboard as mouse input — over USB, LAN/tether/BT-PAN, or internet relay"
          badge={link?.connected ? `Connected (${link.transport})` : "Not connected"}>
          <ol className="list-decimal ml-5 mt-3 space-y-1 text-sm" style={{ color: "#c3cedd" }}>
            <li>On the phone's DroidLink app: open <b>Connect</b>, note the <b>pairing token</b>, tap Start listening.</li>
            <li>Type/paste that pairing code below, then press <b>Enter</b> — it connects right away (by IP if you typed one, otherwise by USB). Same code works for every later connection.</li>
          </ol>
          <div className="flex gap-2 mt-3 flex-wrap items-center">
            <input className="btn font-mono text-xs" style={{ cursor: "text", width: 220 }} placeholder="Pairing code (from phone app)" value={linkToken} onChange={(e) => setLinkToken(e.target.value)} onKeyDown={onEnter} autoFocus />
            <input className="btn font-mono text-xs" style={{ cursor: "text", width: 170 }} placeholder="Phone IP — optional (Wi-Fi/tether/BT)" value={linkIp} onChange={(e) => setLinkIp(e.target.value)} onKeyDown={onEnter} />
            <button className="btn" disabled={busy || !linkToken.trim() || !linkIp.trim()} onClick={() => void connectByIpBtn()}>Connect by IP</button>
            <button className="btn btn-primary" disabled={busy || !linkToken.trim()} onClick={() => void connectByUsbBtn()}>Connect by USB / Enter</button>
          </div>
          <p className="text-[11px] mt-1.5" style={{ color: "var(--color-dim)" }}>
            Tip: fill the pairing code, press <b>Enter</b> — done. Leave IP empty to connect by USB cable.
          </p>
          <div className="flex gap-2 mt-2 flex-wrap items-center">
            <input className="btn font-mono text-xs" style={{ cursor: "text", width: 240 }} placeholder="backend server URL" value={linkServer} onChange={(e) => setLinkServer(e.target.value)} />
            <button className="btn" disabled={busy || !linkToken || !linkServer} onClick={() => void act(async () => { await window.droidlink?.linkConnectRelay(linkServer, linkToken); setMsg("Phone app connected via internet relay."); })}>Connect via Internet relay</button>
            <button className="btn" disabled={busy || !link?.connected} onClick={() => void act(async () => { await window.droidlink?.linkDisconnect(); })}>Disconnect</button>
          </div>
          <div className="flex items-center gap-2 mt-3">
            <button className="btn" disabled={busy || !link?.connected}
              onClick={() => void act(async () => { await window.droidlink?.linkSetStreaming(!link!.streaming); })}>
              {link?.streaming ? "Stop sharing laptop screen" : "Share laptop screen to phone"}
            </button>
            <span className="text-xs" style={{ color: "var(--color-dim)" }}>
              {link?.connected ? `frames sent: ${link.framesSent}` : "connect first, then share — control from the phone works either way"}
            </span>
          </div>
          {link?.error && <p className="text-xs mt-2" style={{ color: "var(--color-bad)" }}>{link.error}</p>}
        </Card>

        <div className="card p-5">
          <div className="flex items-center gap-3">
            <SmartphoneIcon size={20} style={{ color: "var(--color-accent)" }} />
            <div>
              <div className="font-medium">Mobile network / Internet (anywhere)</div>
              <div className="text-xs" style={{ color: "var(--color-dim)" }}>
                Works from mobile data or any network once both sides reach the backend. Setup once:
              </div>
            </div>
          </div>
          <ol className="list-decimal ml-5 mt-3 space-y-1 text-sm" style={{ color: "#c3cedd" }}>
            <li>Run the backend (laptop: <span className="font-mono text-xs">npm run dev:backend</span>, or your server/VPS) and note its URL.</li>
            <li>Pick a long relay token here → <b>Register token</b>. Enter the <b>same token</b> in the phone app (Connect → Internet → Relay token).</li>
            <li>Phone: tap <b>Start + connect relay</b>. Laptop: <b>Connect via Internet relay</b> (Phone App Link card above) + Share screen. Both auto-reconnect.</li>
          </ol>
          <div className="flex gap-2 mt-3 flex-wrap items-center">
            <input className="btn font-mono text-xs" style={{ cursor: "text", width: 230 }} placeholder="backend URL e.g. http://192.168.0.100:8787" value={linkServer} onChange={(e) => setLinkServer(e.target.value)} />
            <input className="btn font-mono text-xs" style={{ cursor: "text", width: 230 }} placeholder="relay token (16+ chars, same on phone)" value={relayToken} onChange={(e) => setRelayToken(e.target.value)} />
            <button className="btn" disabled={busy || relayToken.length < 16 || !linkServer}
              onClick={() => void act(async () => {
                const r = await window.droidlink?.linkRegisterRelay(linkServer, relayToken);
                if (!r?.ok) throw new Error("register failed");
                setMsg("Relay token registered on backend. Enter the same token + URL in the phone app, tap Start + connect relay there, then Connect via Internet relay above.");
              })}>Register token</button>
          </div>
          <p className="text-[11px] mt-2" style={{ color: "var(--color-dim)" }}>
            Honest limits: over mobile data the laptop screen streams as ~1 fps JPEG frames and native phone video is LAN/USB/fastest; secure/DRM screens stay black (OS rule). Backend must be reachable from the phone's network (public IP/port-forward/VPS for true anywhere use).
          </p>
        </div>

        {msg && <p className="text-sm" style={{ color: "var(--color-ok)" }}>{msg}</p>}
        {err && <p className="text-sm" style={{ color: "var(--color-bad)" }}>{err}</p>}
      </div>
    </div>
  );
}
