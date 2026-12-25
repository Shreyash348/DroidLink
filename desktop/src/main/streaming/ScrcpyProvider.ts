import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Phase 3 streaming transport: scrcpy (GPL-3.0, separate binary provisioned
 *  by scripts/get-scrcpy.ps1 into desktop/resources/scrcpy — not part of
 *  DroidLink's own code). It opens its own window and handles video +
 *  control input itself. The native MediaProjection/WebRTC provider will
 *  implement this same start/stop/status surface later (Phase 3 native). */
export interface MirrorOptions {
  maxSize: number; // 0 = native (scrcpy default 0)
  maxFps: number;
  bitrateMbps: number;
  recordPath?: string; // .mp4 recorded by scrcpy itself
}
export type MirrorState = { running: boolean; serial?: string; error?: string; startedAt?: string };

export class ScrcpyProvider {
  private child: ChildProcess | null = null;
  private state: MirrorState = { running: false };
  private listeners = new Set<(s: MirrorState) => void>();

  findScrcpy(): string | null {
    const exe = process.platform === "win32" ? "scrcpy.exe" : "scrcpy";
    const candidates = [
      process.env.DROIDLINK_SCRCPY_PATH,
      join(process.resourcesPath ?? "", "scrcpy", exe),
      join(process.cwd(), "resources", "scrcpy", exe),
    ].filter(Boolean) as string[];
    for (const c of candidates) if (existsSync(c)) return c;
    return "scrcpy"; // PATH fallback
  }

  onState(cb: (s: MirrorState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit(s: MirrorState) {
    this.state = s;
    for (const cb of this.listeners) cb(s);
  }
  status(): MirrorState { return this.state; }

  start(serial: string, opts: MirrorOptions): MirrorState {
    if (!/^[A-Za-z0-9._:\-]+$/.test(serial)) throw new Error("invalid device serial");
    if (this.child && !this.child.killed) this.stop();
    const args = [`--serial=${serial}`, `--window-title=DroidLink Mirror`];
    if (opts.maxSize > 0) args.push(`--max-size=${Math.round(opts.maxSize)}`);
    if (opts.maxFps > 0) args.push(`--max-fps=${Math.round(opts.maxFps)}`);
    if (opts.bitrateMbps > 0) args.push(`--video-bit-rate=${Math.round(opts.bitrateMbps)}M`);
    if (opts.recordPath) {
      if (!/\.mp4$/i.test(opts.recordPath) || /["\n\r]/.test(opts.recordPath)) throw new Error("recording path must be a .mp4 path");
      args.push(`--record=${opts.recordPath}`);
    }
    const exe = this.findScrcpy() ?? "scrcpy";
    let errText = "";
    const child = spawn(exe, args, { windowsHide: false });
    this.child = child;
    const serialRef = serial;
    child.stderr?.on("data", (d) => { errText += d.toString(); });
    child.stdout?.on("data", (d) => { errText += d.toString(); });
    child.on("error", (e) => {
      this.child = null;
      this.emit({ running: false, serial: serialRef, error: `${e.message} — run scripts/get-scrcpy.ps1 or set DROIDLINK_SCRCPY_PATH` });
    });
    child.on("close", (code) => {
      const wasRunning = this.state.running;
      this.child = null;
      if (wasRunning) this.emit({ running: false, serial: serialRef, error: code && code !== 0 ? errText.trim().split(/\r?\n/).pop() : undefined });
    });
    this.emit({ running: true, serial, startedAt: new Date().toISOString() });
    return this.state;
  }

  stop(): void {
    if (this.child && !this.child.killed) this.child.kill();
    this.child = null;
    this.emit({ running: false });
  }
}
