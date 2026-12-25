import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { AdbManager } from "./AdbManager.js";

const execFileAsync = promisify(execFile);

/** ADB input provider (Phase 4, provider #1). Every command is an execFile
 *  arg array — no shell strings are ever built from renderer input.
 *  Coordinates are normalised 0..1 (protocol v1) and mapped to pixels here.
 *  This provider works for USB/Wi-Fi debugging sessions only; it cannot
 *  bypass lockscreens or secure screens, and neither do we. */
export const KEYCODES = {
  HOME: 3, BACK: 4, ENTER: 66, ESCAPE: 111, TAB: 61, DELETE: 67,
  DPAD_UP: 19, DPAD_DOWN: 20, DPAD_LEFT: 21, DPAD_RIGHT: 22, DPAD_CENTER: 23,
  VOLUME_UP: 24, VOLUME_DOWN: 25, META: 82, RECENTS: 187,
} as const;
export type ControlKey = keyof typeof KEYCODES;

export interface ScreenSize { width: number; height: number }

export class RemoteControl {
  constructor(private adb: AdbManager) {}

  private adbPath(): string {
    return this.adb.findAdb() ?? "adb";
  }

  private run(args: string[], timeoutMs = 15_000): Promise<string> {
    return execFileAsync(this.adbPath(), args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4_000_000 })
      .then((r) => r.stdout);
  }

  private static serial(serial: string): string {
    if (!/^[A-Za-z0-9._:\-]+$/.test(serial) || serial.length > 256) throw new Error("invalid device serial");
    return serial;
  }
  private static norm(v: number): number {
    if (!Number.isFinite(v)) throw new Error("invalid coordinate");
    return Math.min(1, Math.max(0, v));
  }

  private async px(serial: string, size?: ScreenSize): Promise<ScreenSize> {
    if (size && size.width > 0 && size.height > 0) return size;
    const info = await this.adb.readDeviceInfo(serial);
    if (!info.screenWidth || !info.screenHeight) throw new Error("could not read screen size from device");
    return { width: info.screenWidth, height: info.screenHeight };
  }

  async tap(serialRaw: string, nx: number, ny: number, size?: ScreenSize): Promise<void> {
    const serial = RemoteControl.serial(serialRaw);
    const s = await this.px(serial, size);
    await this.run(["-s", serial, "shell", "input", "tap",
      String(Math.round(RemoteControl.norm(nx) * (s.width - 1))),
      String(Math.round(RemoteControl.norm(ny) * (s.height - 1)))]);
  }

  async swipe(serialRaw: string, fromNX: number, fromNY: number, toNX: number, toNY: number, durationMs = 300, size?: ScreenSize): Promise<void> {
    const serial = RemoteControl.serial(serialRaw);
    const s = await this.px(serial, size);
    const dur = Math.min(5000, Math.max(50, Math.round(durationMs)));
    const X = (v: number) => String(Math.round(RemoteControl.norm(v) * (s.width - 1)));
    const Y = (v: number) => String(Math.round(RemoteControl.norm(v) * (s.height - 1)));
    await this.run(["-s", serial, "shell", "input", "swipe", X(fromNX), Y(fromNY), X(toNX), Y(toNY), String(dur)]);
  }

  async key(serialRaw: string, key: ControlKey): Promise<void> {
    const serial = RemoteControl.serial(serialRaw);
    const code = KEYCODES[key];
    if (code == null) throw new Error("unsupported key");
    await this.run(["-s", serial, "shell", "input", "keyevent", String(code)]);
  }

  /** Types text into the currently focused field using `input text`.
   *  Restricted charset (letters/digits/common punctuation); spaces become
   *  %s as required by the input command. This is typing, not clipboard. */
  async typeText(serialRaw: string, text: string): Promise<void> {
    const serial = RemoteControl.serial(serialRaw);
    if (text.length === 0 || text.length > 500 || !/^[A-Za-z0-9 @._%+\-'/:,!?()]+$/.test(text))
      throw new Error("text contains unsupported characters (max 500 chars)");
    const encoded = text.replace(/ /g, "%s");
    await this.run(["-s", serial, "shell", "input", "text", encoded]);
  }

  /** Spawn helper for long-running adb children (transfers), tracked by caller. */
  spawnAdb(args: string[]): ChildProcess {
    return spawn(this.adbPath(), args, { windowsHide: true });
  }
}
