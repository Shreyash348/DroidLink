import { createConnection, type Socket } from "node:net";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { app, clipboard, desktopCapturer, screen } from "electron";

const execFileAsync = promisify(execFile);

/** Laptop side of the pair-once phone link (USB forward / LAN / tether /
 *  BT-PAN direct TCP, or internet relay through the DroidLink backend).
 *  Pushes laptop-screen frames to the phone app; receives phone input
 *  (tap/swipe/keys/text) and injects it into Windows.
 *  Input injection uses a fixed PowerShell script with validated numeric
 *  arguments only — phone input never becomes a shell string. */
export interface LinkState { connected: boolean; transport: string; streaming: boolean; framesSent: number; error?: string }

const SENDKEYS: Record<string, string> = {
  ENTER: "{ENTER}", ESCAPE: "{ESC}", TAB: "{TAB}", BACKSPACE: "{BACKSPACE}", DELETE: "{DELETE}",
  SPACE: " ", ARROW_UP: "{UP}", ARROW_DOWN: "{DOWN}", ARROW_LEFT: "{LEFT}", ARROW_RIGHT: "{RIGHT}",
  HOME: "{HOME}", END: "{END}", PAGE_UP: "{PGUP}", PAGE_DOWN: "{PGDN}", META: "{LWIN}",
};

export class PhoneLink {
  private tcp: Socket | null = null;
  private ws: WebSocket | null = null;
  private state: LinkState = { connected: false, transport: "none", streaming: false, framesSent: 0 };
  private listeners = new Set<(s: LinkState) => void>();
  private frameListeners = new Set<(f: { dataB64: string; key: boolean }) => void>();
  private sensitive = false;
  /** Sensitive-app shield: while a payment/password app is in front on the
   *  phone, laptop->phone frames pause and phone->laptop input is dropped. */
  setSensitive(on: boolean): void { this.sensitive = on; }
  isSensitive(): boolean { return this.sensitive; }
  onFrame(cb: (f: { dataB64: string; key: boolean }) => void): () => void {
    this.frameListeners.add(cb);
    return () => this.frameListeners.delete(cb);
  }
  private emitFrame(f: { dataB64: string; key: boolean }) { for (const cb of this.frameListeners) cb(f); }

  /** Asks the phone encoder for a fresh keyframe (with SPS/PPS prepended). */
  requestKeyframe(): void {
    if (this.tcp) this.tcp.write(JSON.stringify({ type: "REQUEST_KEYFRAME" }) + "\n");
    else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        version: 1, type: "CONNECTION_STATUS", requestId: `kf-${Date.now()}`, deviceId: "phone",
        payload: { kind: "input", type: "REQUEST_KEYFRAME" },
      }));
    }
  }

  /** Sends laptop clipboard text to the phone app (sets its clipboard). */
  sendClipboardToPhone(text: string): void {
    const clean = text.slice(0, 100_000);
    if (this.tcp) this.tcp.write(JSON.stringify({ type: "CLIPBOARD_SET", text: clean, origin: "laptop" }) + "\n");
    else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        version: 1, type: "CLIPBOARD_UPDATE", requestId: `clip-${Date.now()}`, deviceId: "phone",
        payload: { kind: "input", type: "CLIPBOARD_SET", text: clean, origin: "laptop" },
      }));
    }
  }
  private frameTimer: NodeJS.Timeout | null = null;
  private capturing = false;
  private scriptPath: string | null = null;

  onState(cb: (s: LinkState) => void): () => void { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  status(): LinkState { return this.state; }
  private emit(patch: Partial<LinkState>) { this.state = { ...this.state, ...patch }; for (const cb of this.listeners) cb(this.state); }

  // ---------- transports ----------
  async connectTcp(ip: string, token: string): Promise<LinkState> {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error("invalid IP address");
    this.disconnect();
    const sock = createConnection({ host: ip, port: 27184 });
    this.tcp = sock;
    let buffer = "";
    const authed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("phone app did not respond — is ConnectionService listening and the token correct?")), 9000);
      sock.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        let idx: number;
        while ((idx = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (!line) continue;
          try {
            const msg = JSON.parse(line) as Record<string, unknown>;
            if (msg.type === "AUTH_OK") { clearTimeout(timer); resolve(); }
            else if (msg.type === "AUTH_FAIL") { clearTimeout(timer); reject(new Error("pairing token rejected by phone")); }
            else if (msg.type === "FRAME_H264") this.emitFrame({ dataB64: String(msg.data ?? ""), key: msg.key === true });
            else void this.handleInput(msg);
          } catch { /* ignore partial lines */ }
        }
      });
    });
    sock.on("connect", () => sock.write(JSON.stringify({ type: "AUTH", token }) + "\n"));
    sock.on("error", (e) => this.emit({ connected: false, transport: "none", error: e.message }));
    sock.on("close", () => { if (this.tcp === sock) { this.tcp = null; this.emit({ connected: false, transport: "none" }); this.stopFrames(); } });
    await authed;
    this.emit({ connected: true, transport: ip === "127.0.0.1" ? "usb" : "wifi", error: undefined });
    if (this.state.streaming) this.startFrames();
    return this.state;
  }

  /** Registers the relay pairing token hash on the backend (idempotent). */
  async registerRelayToken(serverUrl: string, token: string): Promise<{ ok: boolean }> {
    const base = serverUrl.trim().replace(/\/+$/, "");
    const r = await fetch(`${base}/api/relay/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`relay register failed (${r.status}) — is the backend running at ${base}?`);
    return { ok: true };
  }

  async connectRelay(serverUrl: string, token: string): Promise<LinkState> {
    this.disconnect();
    const base = serverUrl.trim().replace(/\/+$/, "");
    const wsUrl = base.replace(/^http:\/\//, "ws://").replace(/^https:\/\//, "wss://") +
      `/ws/signaling?token=${encodeURIComponent(token)}&deviceId=laptop`;
    let lastErr: Error | null = null;
    let ws: WebSocket | null = null;
    for (let attempt = 1; attempt <= 3 && !ws; attempt++) {
      try {
        const cand = new WebSocket(wsUrl);
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("timeout")), 8000);
          cand.onopen = () => { clearTimeout(timer); resolve(); };
          cand.onerror = () => { clearTimeout(timer); reject(new Error("ws error")); };
        });
        ws = cand;
      } catch (e) {
        lastErr = e instanceof Error ? e : new Error(String(e));
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
    if (!ws) throw new Error(`relay connect failed after 3 tries (${lastErr?.message}) — check server URL, run “Register token”, and that the backend is reachable from this network.`);
    this.ws = ws;
    ws.onmessage = (ev) => {
      try {
        const env = JSON.parse(String(ev.data)) as { type?: string; payload?: Record<string, unknown> };
        const payload = env.payload ?? {};
        if (payload.kind === "input" || env.type?.startsWith("INPUT_")) void this.handleInput(payload as Record<string, unknown>);
      } catch { /* ignore */ }
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.emit({ connected: false, transport: "none" }); this.stopFrames(); } };
    this.emit({ connected: true, transport: "internet", error: undefined });
    if (this.state.streaming) this.startFrames();
    return this.state;
  }

  disconnect(): void {
    this.stopFrames();
    try { this.tcp?.destroy(); } catch { /* noop */ }
    try { this.ws?.close(); } catch { /* noop */ }
    this.tcp = null; this.ws = null;
    this.emit({ connected: false, transport: "none" });
  }

  setStreaming(on: boolean): LinkState {
    this.emit({ streaming: on });
    if (on && this.state.connected) this.startFrames();
    if (!on) this.stopFrames();
    return this.state;
  }

  // ---------- laptop screen frames -> phone ----------
  private startFrames(): void {
    if (this.frameTimer) return;
    this.frameTimer = setInterval(() => void this.captureOnce(), 800);
    void this.captureOnce();
  }
  private stopFrames(): void { if (this.frameTimer) { clearInterval(this.frameTimer); this.frameTimer = null; } }

  private async captureOnce(): Promise<void> {
    if (this.capturing || !this.state.connected || this.sensitive) return;
    this.capturing = true;
    try {
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 854, height: 480 }, fetchWindowIcons: false });
      const src = sources[0];
      if (!src || src.thumbnail.isEmpty()) return;
      const png = src.thumbnail.toJPEG(65);
      const b64 = png.toString("base64");
      const size = src.thumbnail.getSize();
      this.sendFrame(b64, size.width, size.height);
      this.emit({ framesSent: this.state.framesSent + 1 });
    } catch { /* next tick retries */ }
    finally { this.capturing = false; }
  }

  private sendFrame(b64: string, w: number, h: number): void {
    if (this.tcp) {
      this.tcp.write(JSON.stringify({ type: "FRAME", png: b64, w, h }) + "\n");
    } else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        version: 1, type: "CONNECTION_STATUS", requestId: `frame-${Date.now()}`, deviceId: "phone",
        payload: { kind: "frame", png: b64, w, h },
      }));
    }
  }

  // ---------- phone input -> Windows ----------
  private async handleInput(msg: Record<string, unknown>): Promise<void> {
    if (this.sensitive) return; // shield: never inject input while a sensitive app is front
    try {
      const type = String(msg.type ?? "");
      if (type === "CLIPBOARD_SET") {
        const text = String(msg.text ?? "").slice(0, 100_000);
        if (text) clipboard.writeText(text);
      } else if (type === "INPUT_TOUCH") {
        const { width, height } = screen.getPrimaryDisplay().size;
        const px = (v: unknown) => {
          const n = Number(v);
          if (!Number.isFinite(n)) throw new Error("invalid coordinate");
          return Math.round(Math.min(1, Math.max(0, n)));
        };
        const X = (v: unknown) => Math.round(px(v) * width);
        const Y = (v: unknown) => Math.round(px(v) * height);
        const action = String(msg.action ?? "tap");
        if (action === "swipe" && msg.fromX != null) {
          await this.injectMouse("drag", X(msg.fromX), Y(msg.fromY), X(msg.toX), Y(msg.toY), Math.min(2000, Math.max(80, Number(msg.durationMs ?? 350) || 350)));
        } else {
          await this.injectMouse("click", X(msg.x), Y(msg.y), 0, 0, 0);
        }
      } else if (type === "INPUT_KEY") {
        const key = String(msg.key ?? "");
        if (key === "VOLUME_UP" || key === "VOLUME_DOWN") {
          await this.injectMouse(key === "VOLUME_UP" ? "volup" : "voldown", 0, 0, 0, 0, 0);
        } else {
          const sendKeys = SENDKEYS[key];
          if (!sendKeys) throw new Error("unsupported key");
          await this.injectKeys(sendKeys);
        }
      } else if (type === "INPUT_TEXT") {
        const text = String(msg.text ?? "");
        if (text.length === 0 || text.length > 500) return;
        for (const ch of text) if (!/^[A-Za-z0-9 @._%+\-'/:,!?()]$/.test(ch)) return;
        await this.injectKeys(text.split("").map((c) => "+^%~()[]{}".includes(c) ? `{${c}}` : c).join(""));
      }
    } catch (e) {
      this.emit({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  private script(): string {
    if (this.scriptPath && existsSync(this.scriptPath)) return this.scriptPath;
    const ps = `
param([string]$Mode,[int]$X=0,[int]$Y=0,[int]$ToX=0,[int]$ToY=0,[int]$Dur=0,[string]$Keys="")
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class U {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,int e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, int extra);
}
"@
Add-Type -AssemblyName System.Windows.Forms
if ($Mode -eq "click") { [U]::SetCursorPos($X,$Y) | Out-Null; [U]::mouse_event(2,0,0,0,0); [U]::mouse_event(4,0,0,0,0) }
elseif ($Mode -eq "drag") { [U]::SetCursorPos($X,$Y) | Out-Null; [U]::mouse_event(2,0,0,0,0); $steps=14; for ($i=1;$i -le $steps;$i++){ [U]::SetCursorPos([int]($X+($ToX-$X)*$i/$steps),[int]($Y+($ToY-$Y)*$i/$steps)) | Out-Null; Start-Sleep -Milliseconds ([int]($Dur/$steps)) }; [U]::mouse_event(4,0,0,0,0) }
elseif ($Mode -eq "volup") { [U]::keybd_event(0xAF,0,0,0); [U]::keybd_event(0xAF,0,2,0) }
elseif ($Mode -eq "voldown") { [U]::keybd_event(0xAE,0,0,0); [U]::keybd_event(0xAE,0,2,0) }
elseif ($Mode -eq "keys" -and $Keys) { [System.Windows.Forms.SendKeys]::SendWait($Keys) }
`;
    const path = join(app.getPath("userData"), "droidlink-input.ps1");
    writeFileSync(path, ps, "utf8");
    this.scriptPath = path;
    return path;
  }

  private async injectMouse(mode: string, x: number, y: number, toX: number, toY: number, dur: number): Promise<void> {
    await execFileAsync("powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", this.script(), "-Mode", mode,
        "-X", String(x), "-Y", String(y), "-ToX", String(toX), "-ToY", String(toY), "-Dur", String(dur)],
      { timeout: 15_000, windowsHide: true });
  }
  private async injectKeys(keys: string): Promise<void> {
    await execFileAsync("powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", this.script(), "-Mode", "keys", "-Keys", keys],
      { timeout: 15_000, windowsHide: true });
  }
}
