import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DeviceInfo } from "@droidlink/shared";
import { parseDevicesOutput, parseBattery, parseStorage, parseSizeDump } from "./parse.js";

const execFileAsync = promisify(execFile);

/** ADB access for USB / Wi-Fi debugging sessions.
 *  Security rules: execFile only (never a shell string), fixed argument
 *  arrays, serials validated before use, and ADB is only ever contacted on
 *  localhost — it is never exposed to the public internet by this app.
 *  Locates adb from DROIDLINK_ADB_PATH, ANDROID_HOME/ANDROID_SDK_ROOT
 *  platform-tools, the default Windows SDK location, bundled resources,
 *  then PATH. */
export class AdbManager {
  private cachedPath: string | null = null;

  findAdb(): string | null {
    if (this.cachedPath && existsSync(this.cachedPath)) return this.cachedPath;
    const exe = process.platform === "win32" ? "adb.exe" : "adb";
    const candidates: string[] = [];
    if (process.env.DROIDLINK_ADB_PATH) candidates.push(process.env.DROIDLINK_ADB_PATH);
    for (const root of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT].filter(Boolean) as string[])
      candidates.push(join(root, "platform-tools", exe));
    candidates.push(join(homedir(), "AppData", "Local", "Android", "Sdk", "platform-tools", exe));
    candidates.push(join(process.resourcesPath ?? "", "adb", exe));
    for (const c of candidates) if (c && existsSync(c)) { this.cachedPath = c; return c; }
    this.cachedPath = "adb"; // fall back to PATH; execFile will error clearly if absent
    return this.cachedPath;
  }

  status(): { available: boolean; path: string | null } {
    const p = this.findAdb();
    return { available: !!p && (p === "adb" || existsSync(p)), path: p };
  }

  private async run(args: string[]): Promise<string> {
    const adb = this.findAdb();
    if (!adb) throw new Error("adb not found — install Android Platform Tools or set DROIDLINK_ADB_PATH");
    const { stdout } = await execFileAsync(adb, args, { timeout: 15_000, windowsHide: true, maxBuffer: 2_000_000 });
    return stdout;
  }

  /** Serials come from adb output; validate before interpolating into -s. */
  private assertSerial(serial: string): string {
    if (!/^[A-Za-z0-9._:\-]+$/.test(serial) || serial.length > 256)
      throw new Error("invalid device serial");
    return serial;
  }

  async listDevices(): Promise<{
    adb: { available: boolean; path: string | null };
    devices: DeviceInfo[];
    error?: string;
  }> {
    const adbStatus = this.status();
    if (!adbStatus.available) return { adb: adbStatus, devices: [], error: "Android Platform Tools (adb) not found. Install the Android SDK platform-tools or set DROIDLINK_ADB_PATH." };
    try {
      const out = await this.run(["devices", "-l"]);
      const basics = parseDevicesOutput(out);
      const devices: DeviceInfo[] = [];
      for (const b of basics) {
        const info: DeviceInfo = {
          serial: b.serial,
          model: b.model ?? "Android device",
          manufacturer: "",
          androidVersion: "",
          state: b.state,
          connectionType: b.serial.includes(":") ? "wifi" : "usb",
        };
        if (b.state === "device") {
          try { Object.assign(info, await this.readDeviceInfo(b.serial)); } catch { /* keep partial info */ }
        }
        devices.push(info);
      }
      return { adb: adbStatus, devices };
    } catch (err) {
      return { adb: adbStatus, devices: [], error: err instanceof Error ? err.message : String(err) };
    }
  }

  async readDeviceInfo(serialRaw: string): Promise<Partial<DeviceInfo>> {
    const serial = this.assertSerial(serialRaw);
    const getprop = async (key: string) => (await this.run(["-s", serial, "shell", "getprop", key])).trim();
    const [hwSerial, model, manufacturer, release, sdk, batteryOut, dfOut, sizeOut] = await Promise.all([
      getprop("ro.serialno").catch(() => ""),
      getprop("ro.product.model").catch(() => ""),
      getprop("ro.product.manufacturer").catch(() => ""),
      getprop("ro.build.version.release").catch(() => ""),
      getprop("ro.build.version.sdk").catch(() => ""),
      this.run(["-s", serial, "shell", "dumpsys", "battery"]).catch(() => ""),
      this.run(["-s", serial, "shell", "df", "/data"]).catch(() => ""),
      this.run(["-s", serial, "shell", "wm", "size"]).catch(() => ""),
    ]);
    const battery = parseBattery(batteryOut);
    const storage = parseStorage(dfOut);
    const size = parseSizeDump(sizeOut);
    return {
      hardwareSerial: hwSerial || undefined,
      model: model || undefined,
      manufacturer,
      androidVersion: release,
      apiLevel: sdk ? parseInt(sdk, 10) : undefined,
      batteryPercent: battery.percent,
      charging: battery.charging,
      storageTotalBytes: storage.totalBytes,
      storageFreeBytes: storage.freeBytes,
      screenWidth: size.width,
      screenHeight: size.height,
    };
  }

  /** tap is the only Phase-2 input helper; full input mapping is Phase 4. */
  async tap(serialRaw: string, x: number, y: number): Promise<void> {
    const serial = this.assertSerial(serialRaw);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("invalid coordinates");
    await this.run(["-s", serial, "shell", "input", "tap", String(Math.round(x)), String(Math.round(y))]);
  }

  async restartServer(): Promise<void> {
    await this.run(["kill-server"]).catch(() => undefined);
    await this.run(["start-server"]).catch(() => undefined);
  }
}
