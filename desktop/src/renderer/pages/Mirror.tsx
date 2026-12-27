import { useEffect, useRef, useState } from "react";
import {
  Camera, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, Home,
  Keyboard, Lock, MonitorSmartphone, MousePointer2, Square, Video,
} from "lucide-react";
import { useStore } from "../stores/devices";
import type { MirrorOptions, MirrorState, ControlKey } from "../../preload/index.js";

const PRESETS: Record<string, { label: string; opts: MirrorOptions }> = {
  low: { label: "Low (fast)", opts: { maxSize: 480, maxFps: 15, bitrateMbps: 1 } },
  balanced: { label: "Balanced (recommended)", opts: { maxSize: 720, maxFps: 30, bitrateMbps: 2 } },
  high: { label: "High", opts: { maxSize: 1080, maxFps: 60, bitrateMbps: 8 } },
  maximum: { label: "Maximum (native)" , opts: { maxSize: 0, maxFps: 60, bitrateMbps: 16 } },
};

/** Splits Annex-B H.264 into NALs; returns AVCC sample (SPS/PPS removed,
 *  length-prefixed) plus SPS/PPS for the decoder description. */
function annexBToAvcc(data: Uint8Array): { sample: Uint8Array; sps?: Uint8Array; pps?: Uint8Array } {
  const starts: Array<{ at: number; len: number }> = [];
  for (let i = 0; i + 3 < data.length; i++) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1) { starts.push({ at: i, len: 4 }); i += 3; }
    else if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) { starts.push({ at: i, len: 3 }); i += 2; }
  }
  const nals: Uint8Array[] = [];
  let sps: Uint8Array | undefined; let pps: Uint8Array | undefined;
  for (let s = 0; s < starts.length; s++) {
    const from = starts[s]!.at + starts[s]!.len;
    const to = s + 1 < starts.length ? starts[s + 1]!.at : data.length;
    const nal = data.slice(from, to);
    if (nal.length === 0) continue;
    const type = nal[0]! & 0x1f;
    if (type === 7) sps = nal; else if (type === 8) pps = nal; else {
      const len = new Uint8Array(4);
      new DataView(len.buffer).setUint32(0, nal.length);
      nals.push(len, nal);
    }
  }
  const total = nals.reduce((a, n) => a + n.length, 0);
  const sample = new Uint8Array(total);
  let off = 0;
  for (const n of nals) { sample.set(n, off); off += n.length; }
  return { sample, sps, pps };
}
function avccDescription(sps: Uint8Array, pps: Uint8Array): Uint8Array {
  const out = new Uint8Array(7 + 2 + sps.length + 1 + 2 + pps.length);
  let o = 0;
  out[o++] = 1; out[o++] = sps[1] ?? 0x64; out[o++] = sps[2] ?? 0; out[o++] = sps[3] ?? 0x1f;
  out[o++] = 0xff; out[o++] = 0xe1;
  out[o++] = (sps.length >> 8) & 0xff; out[o++] = sps.length & 0xff;
  out.set(sps, o); o += sps.length;
  out[o++] = 1;
  out[o++] = (pps.length >> 8) & 0xff; out[o++] = pps.length & 0xff;
  out.set(pps, o);
  return out;
}
const hex2 = (n: number) => n.toString(16).padStart(2, "0");

const KEYS: Array<{ key: ControlKey; label: string }> = [
  { key: "HOME", label: "Home" }, { key: "BACK", label: "Back" }, { key: "RECENTS", label: "Recents" },
  { key: "ENTER", label: "Enter" }, { key: "ESCAPE", label: "Escape" }, { key: "TAB", label: "Tab" },
  { key: "DELETE", label: "Delete" }, { key: "VOLUME_UP", label: "Volume +" }, { key: "VOLUME_DOWN", label: "Volume −" },
];

/** Screen Mirror + Remote Control — one merged page (Phase 3 + 4).
 *  The phone screen streams into this page as live frames; click / drag
 *  directly on the picture to tap / swipe. The smooth-video scrcpy window
 *  is optional alongside. All control buttons live here — you are never
 *  asked to control a screen you cannot see. */
export function MirrorPage() {
  const devices = useStore((s) => s.devices);
  const device = devices.find((d) => d.state === "device" && d.connectionType === "usb") ?? devices.find((d) => d.state === "device");
  const serial = device?.serial;
  const size = device?.screenWidth && device?.screenHeight ? { width: device.screenWidth, height: device.screenHeight } : undefined;

  const [mirrorState, setMirrorState] = useState<MirrorState>({ running: false });
  const [preset, setPreset] = useState("balanced");
  const [recordPath, setRecordPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [nativeOn, setNativeOn] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const tsRef = useRef(0);
  const [live, setLive] = useState(true);
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number } | null>(null);
  const [frameErr, setFrameErr] = useState<string | null>(null);
  const frameCount = useRef(0);
  const downAt = useRef<{ x: number; y: number; t: number } | null>(null);

  const [text, setText] = useState("");
  const [ctlMsg, setCtlMsg] = useState<string | null>(null);
  const [sensitive, setSensitive] = useState<{ on: boolean; pkg: string | null }>({ on: false, pkg: null });
  useEffect(() => window.droidlink?.onSensitiveChanged((s) => setSensitive({ on: s.sensitive, pkg: s.pkg })), []);

  useEffect(() => {
    void window.droidlink?.mirrorStatus().then(setMirrorState).catch(() => undefined);
    return window.droidlink?.onMirrorChanged(setMirrorState);
  }, []);

  // Native smooth video: H.264 (Annex-B) from the phone's MediaCodec capture,
  // decoded with WebCodecs and drawn to a canvas over the screencap preview.
  useEffect(() => {
    if (!nativeOn) { try { decoderRef.current?.close(); } catch { /* noop */ } decoderRef.current = null; return; }
    if (typeof VideoDecoder === "undefined") { setError("WebCodecs not available in this Chromium build"); return; }
    const ensureDecoder = (codec: string, desc: Uint8Array) => {
      if (decoderRef.current && decoderRef.current.state === "configured") return;
      try { decoderRef.current?.close(); } catch { /* noop */ }
      const dec = new VideoDecoder({
        output: (frame) => {
          const canvas = canvasRef.current;
          if (canvas) {
            canvas.width = frame.displayWidth; canvas.height = frame.displayHeight;
            const ctx = canvas.getContext("2d");
            ctx?.drawImage(frame, 0, 0);
          }
          frame.close();
        },
        error: (e) => setError(`video decode: ${e.message}`),
      });
      dec.configure({ codec, description: desc as BufferSource, optimizeForLatency: true });
      decoderRef.current = dec;
    };
    void window.droidlink?.linkRequestKeyframe().catch(() => undefined);
    const kfTimer = setInterval(() => void window.droidlink?.linkRequestKeyframe().catch(() => undefined), 3000);
    const unsub = window.droidlink?.onLinkFrame(({ dataB64, key }) => {
      const bytes = Uint8Array.from(atob(dataB64), (c) => c.charCodeAt(0));
      const { sample, sps, pps } = annexBToAvcc(bytes);
      if (key && sps && pps) {
        const codec = `avc1.${hex2(sps[1] ?? 0x64)}${hex2(sps[2] ?? 0)}${hex2(sps[3] ?? 0x1f)}`;
        ensureDecoder(codec, avccDescription(sps, pps));
      }
      if (sample.length === 0) return; // config-only chunk (SPS/PPS): decoder now configured
      const dec = decoderRef.current;
      if (!dec || dec.state !== "configured") return;
      tsRef.current += 33333;
      try {
        dec.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: tsRef.current, data: sample as BufferSource }));
      } catch { /* drop undecodable chunk; next keyframe recovers */ }
    });
    return () => { clearInterval(kfTimer); unsub?.(); };
  }, [nativeOn]);

  // Live frame loop: sequential screencap fetches while the page is open.
  // Auto-pauses while scrcpy video runs — the two capture paths would
  // otherwise compete for the encoder/USB and both get slower (lag fix).
  const scrcpyRunning = mirrorState.running;
  useEffect(() => {
    if (!live || !serial) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (scrcpyRunning || sensitive.on) { if (!cancelled) timer = setTimeout(tick, 1000); return; }
      try {
        const b64 = await window.droidlink?.screenFrame(serial);
        if (cancelled) return;
        if (b64) {
          setFrameSrc(`data:image/png;base64,${b64}`);
          setFrameErr(null);
          frameCount.current += 1;
        }
      } catch (e) {
        if (!cancelled) setFrameErr(e instanceof Error ? e.message : String(e));
      }
      if (!cancelled) timer = setTimeout(tick, 120);
    };
    void tick();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [live, serial, scrcpyRunning, sensitive.on]);

  const start = async () => {
    if (!serial) return;
    setBusy(true); setError(null);
    try {
      const s = await window.droidlink?.startMirror(serial, { ...PRESETS[preset]!.opts, recordPath: recordPath ?? undefined });
      if (s) setMirrorState(s);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const stop = async () => { await window.droidlink?.stopMirror(); setMirrorState({ running: false }); };
  const screenshot = async () => {
    if (!serial) return;
    setError(null);
    try {
      const r = await window.droidlink?.screenshot(serial);
      setShot(r ? `Saved ${r.path} (${Math.round(r.bytes / 1024)} KB)` : null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const ctl = async (fn: () => Promise<unknown> | undefined, ok: string) => {
    if (!serial) return;
    setError(null);
    try { await fn(); setCtlMsg(ok); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setCtlMsg(null); }
  };
  const norm = (e: React.PointerEvent<HTMLImageElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  if (!device) {
    return (
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2"><MonitorSmartphone size={20} /> Screen Mirror & Remote Control</h1>
        <div className="card p-6 mt-5 max-w-2xl text-sm" style={{ color: "var(--color-dim)" }}>
          No authorized device — connect your phone via USB (Dashboard), tap Allow on its prompt, and the live
          phone screen with full mouse/keyboard control appears right here on this page.
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-xl font-semibold flex items-center gap-2"><MonitorSmartphone size={20} /> Screen Mirror & Remote Control</h1>
      <p className="text-sm mt-1" style={{ color: "var(--color-dim)" }}>
        {device.model} · live view below — click or drag directly on the phone picture to tap/swipe.
        All keys and typing are on this same page. {live ? "Frames stream via screencap (~1 fps, precise tapping); start scrcpy for smooth video." : "Live view paused."}
      </p>

      <div className="flex gap-5 mt-4 items-start flex-wrap">
        {/* Live phone view */}
        <div>
          <div
            className="rounded-[22px] overflow-hidden select-none relative"
            style={{ width: 300, border: "2px solid #2b3a52", background: "#000", boxShadow: "0 18px 50px rgba(0,0,0,.55)" }}
          >
            {nativeOn && (
              <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" style={{ zIndex: 2 }} />
            )}
            {sensitive.on && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center p-4" style={{ zIndex: 5, background: "#000" }}>
                <Lock size={26} style={{ color: "var(--color-warn)" }} />
                <span className="text-sm font-semibold">Protected app — preview paused</span>
                <span className="text-xs" style={{ color: "var(--color-dim)" }}>
                  {sensitive.pkg ?? "Sensitive app"} is in front. DroidLink hides the screen and blocks remote input while it's open.
                </span>
              </div>
            )}
            {frameSrc ? (
              <img
                src={frameSrc} alt="Phone screen"
                className="w-full block cursor-pointer touch-none"
                draggable={false}
                onLoad={(e) => setFrameSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); downAt.current = { ...norm(e), t: Date.now() }; }}
                onPointerUp={(e) => {
                  const start = downAt.current; downAt.current = null;
                  if (!start) return;
                  const end = norm(e);
                  // map against the actual frame orientation when known
                  const pxSize = frameSize && size && frameSize.w < frameSize.h !== (size.height > size.width) ? { width: size.height, height: size.width } : size;
                  if (Math.hypot(end.x - start.x, end.y - start.y) < 0.02) void ctl(() => window.droidlink?.controlTap(serial!, end.x, end.y, pxSize), `Tap (${end.x.toFixed(2)}, ${end.y.toFixed(2)}) sent`);
                  else void ctl(() => window.droidlink?.controlSwipe(serial!, start.x, start.y, end.x, end.y, Math.min(1500, Date.now() - start.t), pxSize), "Swipe sent");
                }}
              />
            ) : (
              <div className="flex items-center justify-center text-center text-sm p-8" style={{ aspectRatio: "9 / 19.5", color: "var(--color-dim)" }}>
                {live ? (frameErr ? `Waiting for frames… (${frameErr})` : "Loading phone screen…") : "Live view off — toggle it on"}
              </div>
            )}
          </div>
          <p className="text-[11px] mt-2" style={{ width: 300, color: "var(--color-dim)" }}>
            Black screen in a tutoring/banking app? That app is blocking capture on purpose (protected content) — no setting can show it. If it only rejects USB debugging, use Native video above: start sharing from the phone app instead of scrcpy, debugging can stay off.
          </p>
          {device?.connectionType === "usb" && (
            <button className="btn mt-2" style={{ width: 300 }} disabled={busy}
              onClick={async () => {
                setError(null);
                try {
                  await window.droidlink?.connSetAdb(device.serial, false);
                  setCtlMsg("USB debugging switched OFF for protected apps. ADB/scrcpy will disconnect — keep using Native video + Wi-Fi link. Turn debugging back on in phone Developer options when needed.");
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
              }}>
              Turn off USB debugging (for protected apps)
            </button>
          )}
          <div className="flex items-center justify-between mt-2" style={{ width: 300 }}>
            <span className="text-[11px]" style={{ color: "var(--color-dim)" }}>{frameSize ? `${frameSize.w}×${frameSize.h}` : ""} · frame #{frameCount.current}</span>
            <div className="flex gap-1.5">
              <button className="btn btn-primary" onClick={() => setNativeOn(true)} disabled={nativeOn}>Native video</button>
              <button className="btn" onClick={() => setNativeOn(false)} disabled={!nativeOn}>Off</button>
              <button className="btn" onClick={() => setLive((v) => !v)}>{live ? "Pause live view" : "Resume live view"}</button>
            </div>
          </div>
        </div>

        {/* Controls column */}
        <div className="flex-1 min-w-[340px] max-w-[560px] space-y-4">
          <div className="card p-4">
            <div className="flex items-center gap-2 text-sm flex-wrap">
              <span className="dot pulse shrink-0" style={{ background: mirrorState.running ? "var(--color-ok)" : "var(--color-dim)", opacity: mirrorState.running ? 1 : 0.5 }} />
              <span className="font-medium shrink-0">{mirrorState.running ? `scrcpy video since ${mirrorState.startedAt?.slice(11, 19)}` : "scrcpy video off (optional smooth window)"}</span>
              {mirrorState.error && <span className="break-all" style={{ color: "var(--color-bad)" }}>— {mirrorState.error}</span>}
            </div>
            <div className="flex gap-2 mt-3 flex-wrap items-center">
              <select className="btn" value={preset} onChange={(e) => setPreset(e.target.value)} disabled={mirrorState.running}>
                {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              {!mirrorState.running ? (
                <button className="btn btn-primary" disabled={busy} onClick={() => void start()}><Circle size={13} /> Start scrcpy video</button>
              ) : (
                <button className="btn" onClick={() => void stop()}><Square size={13} /> Stop video</button>
              )}
              <button className="btn" onClick={() => void screenshot()}><Camera size={14} /> Screenshot</button>
            </div>
            <div className="flex items-center gap-2 mt-3 text-sm flex-wrap">
              <Video size={15} />
              <span className="text-xs">{recordPath ? <span className="font-mono break-all">{recordPath}</span> : "Not recording the scrcpy window"}</span>
              <button className="btn" disabled={mirrorState.running} onClick={async () => setRecordPath(await window.droidlink?.pickRecordPath() ?? null)}>Choose .mp4…</button>
              {recordPath && <button className="btn" disabled={mirrorState.running} onClick={() => setRecordPath(null)}>Clear</button>}
            </div>
            {shot && <p className="text-xs mt-2" style={{ color: "var(--color-ok)" }}>{shot}</p>}
          </div>

          <div className="card p-4">
            <div className="text-sm font-medium mb-2 flex items-center gap-2"><Home size={14} /> Navigation & keys</div>
            <div className="flex flex-wrap gap-2">
              {KEYS.map(({ key, label }) => (
                <button key={key} className="btn" onClick={() => void ctl(() => window.droidlink?.controlKey(serial!, key), `${key} sent`)}>{label}</button>
              ))}
            </div>
            <div className="flex items-center gap-4 mt-4">
              <div className="flex flex-col items-center gap-1.5">
                <button className="btn" title="D-pad up" onClick={() => void ctl(() => window.droidlink?.controlKey(serial!, "DPAD_UP"), "↑ sent")}><ChevronUp size={15} /></button>
                <div className="flex gap-1.5">
                  <button className="btn" title="D-pad left" onClick={() => void ctl(() => window.droidlink?.controlKey(serial!, "DPAD_LEFT"), "← sent")}><ChevronLeft size={15} /></button>
                  <button className="btn" title="D-pad center / select" onClick={() => void ctl(() => window.droidlink?.controlKey(serial!, "DPAD_CENTER"), "Select sent")}><MousePointer2 size={14} /></button>
                  <button className="btn" title="D-pad right" onClick={() => void ctl(() => window.droidlink?.controlKey(serial!, "DPAD_RIGHT"), "→ sent")}><ChevronRight size={15} /></button>
                </div>
                <button className="btn" title="D-pad down" onClick={() => void ctl(() => window.droidlink?.controlKey(serial!, "DPAD_DOWN"), "↓ sent")}><ChevronDown size={15} /></button>
              </div>
              <p className="text-xs flex-1" style={{ color: "var(--color-dim)" }}>
                Tap directly on the phone picture (left) for precise taps; drag for swipes/scrolls (e.g. swipe up in WhatsApp).
                ADB input cannot dismiss lockscreen/biometric or pay screens — unlock the phone first.
              </p>
            </div>
          </div>

          <div className="card p-4">
            <div className="text-sm font-medium mb-2 flex items-center gap-2"><Keyboard size={14} /> Type text <span className="text-xs font-normal" style={{ color: "var(--color-dim)" }}>(into the focused field — tap a text box on the phone picture first)</span></div>
            <div className="flex gap-2">
              <input className="btn flex-1 text-left" style={{ cursor: "text" }} value={text} onChange={(e) => setText(e.target.value)}
                placeholder="Letters, digits and common punctuation"
                onKeyDown={(e) => { if (e.key === "Enter" && text) void ctl(async () => { await window.droidlink?.controlText(serial!, text); }, "Text typed"); }} />
              <button className="btn btn-primary" disabled={!text} onClick={() => void ctl(async () => { await window.droidlink?.controlText(serial!, text); }, "Text typed")}>Send</button>
            </div>
            {ctlMsg && <p className="text-xs mt-2" style={{ color: "var(--color-ok)" }}>{ctlMsg}</p>}
            {error && <p className="text-xs mt-2 break-all" style={{ color: "var(--color-bad)" }}>{error}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
