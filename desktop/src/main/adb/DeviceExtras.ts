import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile } from "node:fs/promises";
import { AdbManager } from "./AdbManager.js";
import { parsePackages, parseNotifications, parseIpAddr, parseTopActivity, prettyAppName, type ParsedNotification, type PhoneInterface } from "./parse.js";

const execFileAsync = promisify(execFile);

/** Phase 6/7 device extras over ADB: installed apps, active notifications,
 *  screenshots, and Wi-Fi (adb over TCP) connect/pair. All commands are
 *  execFile arg arrays; identifiers are validated before use. */
export class DeviceExtras {
  constructor(private adb: AdbManager) {}
  private adbPath(): string { return this.adb.findAdb() ?? "adb"; }
  private static serial(s: string): string {
    if (!/^[A-Za-z0-9._:\-]+$/.test(s) || s.length > 256) throw new Error("invalid device serial");
    return s;
  }
  private run(args: string[], timeoutMs = 30_000, maxBuffer = 8_000_000): Promise<string> {
    return execFileAsync(this.adbPath(), args, { timeout: timeoutMs, windowsHide: true, maxBuffer }).then((r) => r.stdout);
  }

  async listUserApps(serialRaw: string): Promise<string[]> {
    const serial = DeviceExtras.serial(serialRaw);
    const out = await this.run(["-s", serial, "shell", "pm", "list", "packages", "-3"]);
    return parsePackages(out).sort();
  }

  /** Name-first app list for the mobile-style grid (label derived from the
   *  package id — see prettyAppName), sorted by display name. */
  async listAppsDetailed(serialRaw: string): Promise<Array<{ pkg: string; label: string }>> {
    const pkgs = await this.listUserApps(serialRaw);
    return pkgs
      .map((pkg) => ({ pkg, label: prettyAppName(pkg) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  // ---- Real labels + icons via the on-phone DroidLink agent (IconService).
  // Desktop reaches it only through an adb-forwarded localhost port.
  private static readonly AGENT_PORT = 27183;
  private iconCache = new Map<string, string>();
  private agentReady = false;

  private async agentPing(): Promise<boolean> {
    try {
      const r = await fetch(`http://127.0.0.1:${DeviceExtras.AGENT_PORT}/ping`, { signal: AbortSignal.timeout(900) });
      return r.ok;
    } catch { return false; }
  }

  async ensureIconAgent(serialRaw: string): Promise<boolean> {
    if (this.agentReady && await this.agentPing()) return true;
    const serial = DeviceExtras.serial(serialRaw);
    try {
      await this.run(["-s", serial, "forward", `tcp:${DeviceExtras.AGENT_PORT}`, `tcp:${DeviceExtras.AGENT_PORT}`]);
      await this.run(["-s", serial, "shell", "am", "start-foreground-service", "-n", "com.droidlink/.services.IconService"]);
    } catch { return false; }
    for (let i = 0; i < 6; i++) {
      if (await this.agentPing()) { this.agentReady = true; return true; }
      await new Promise((r) => setTimeout(r, 400));
    }
    return false;
  }

  /** Real launcher labels from PackageManager on the phone (agent), falling
   *  back to pretty names when the agent/APK is unavailable. */
  async listAppsReal(serialRaw: string): Promise<Array<{ pkg: string; label: string; realLabel: boolean }>> {
    const serial = DeviceExtras.serial(serialRaw);
    if (await this.ensureIconAgent(serial)) {
      try {
        const r = await fetch(`http://127.0.0.1:${DeviceExtras.AGENT_PORT}/apps`, { signal: AbortSignal.timeout(8000) });
        if (r.ok) {
          const data = await r.json() as Array<{ pkg: string; label: string }>;
          return data.map((a) => ({ pkg: a.pkg, label: a.label || prettyAppName(a.pkg), realLabel: true }))
            .sort((a, b) => a.label.localeCompare(b.label));
        }
      } catch { /* fall through */ }
    }
    const pkgs = await this.listUserApps(serial);
    return pkgs.map((pkg) => ({ pkg, label: prettyAppName(pkg), realLabel: false }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  /** Real launcher icon (PNG base64, cached) from the on-phone agent. */
  async appIcon(serialRaw: string, pkg: string): Promise<string | null> {
    if (!/^[A-Za-z0-9._]+$/.test(pkg)) throw new Error("invalid package name");
    const cached = this.iconCache.get(pkg);
    if (cached) return cached;
    if (!await this.ensureIconAgent(serialRaw)) return null;
    try {
      const r = await fetch(`http://127.0.0.1:${DeviceExtras.AGENT_PORT}/icon/${pkg}`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      const b64 = buf.toString("base64");
      this.iconCache.set(pkg, b64);
      return b64;
    } catch { return null; }
  }

  /** Opens the app's launcher activity through Android's own intent flow
   *  (resolve-activity + am start) — the same thing tapping its icon does. */
  async openApp(serialRaw: string, pkg: string): Promise<{ opened: string }> {
    const serial = DeviceExtras.serial(serialRaw);
    if (!/^[A-Za-z0-9._]+$/.test(pkg)) throw new Error("invalid package name");
    const resolved = await this.run(["-s", serial, "shell", "cmd", "package", "resolve-activity", "--brief",
      "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", pkg]);
    const lines = resolved.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const component = [...lines].reverse().find((l) => /^[A-Za-z0-9._]+\/[A-Za-z0-9._$]+$/.test(l));
    if (!component) throw new Error(`no launcher activity found for ${pkg}`);
    const out = await this.run(["-s", serial, "shell", "am", "start", "-n", component]);
    return { opened: `${component} — ${out.split(/\r?\n/)[0] ?? ""}`.trim() };
  }

  async appInfo(serialRaw: string, pkg: string): Promise<{ packageName: string; versionName?: string; versionCode?: number; apkPath?: string }> {
    const serial = DeviceExtras.serial(serialRaw);
    if (!/^[A-Za-z0-9._]+$/.test(pkg)) throw new Error("invalid package name");
    const out = await this.run(["-s", serial, "shell", "dumpsys", "package", pkg]);
    const versionName = /versionName=(\S+)/.exec(out)?.[1];
    const versionCodeRaw = /versionCode=(\d+)/.exec(out)?.[1];
    const apkPath = /codePath=(\S+)/.exec(out)?.[1];
    return { packageName: pkg, versionName, versionCode: versionCodeRaw ? parseInt(versionCodeRaw, 10) : undefined, apkPath };
  }

  async listNotifications(serialRaw: string): Promise<ParsedNotification[]> {
    const serial = DeviceExtras.serial(serialRaw);
    const out = await this.run(["-s", serial, "shell", "dumpsys", "notification", "--noredact"], 30_000, 16_000_000);
    // de-duplicate identical pkg+title+text (grouped/shadow records repeat)
    const seen = new Set<string>();
    return parseNotifications(out).filter((n) => {
      const k = `${n.pkg}|${n.title}|${n.text}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  /** Saves a PNG screenshot of the phone screen to a Windows path chosen
   *  by the user (save dialog in main). Captured at the device via screencap,
   *  streamed back as binary through exec-out. */
  async screenshot(serialRaw: string, destPath: string): Promise<{ path: string; bytes: number }> {
    const serial = DeviceExtras.serial(serialRaw);
    if (!/\.png$/i.test(destPath) || /["\n\r]/.test(destPath)) throw new Error("destination must be a .png path");
    const { stdout } = await execFileAsync(this.adbPath(), ["-s", serial, "exec-out", "screencap", "-p"], {
      timeout: 30_000, windowsHide: true, maxBuffer: 64_000_000, encoding: "buffer",
    });
    await writeFile(destPath, stdout as Buffer);
    return { path: destPath, bytes: (stdout as Buffer).length };
  }

  /** All phone IPv4 interfaces (Wi-Fi / USB-tether rndis0 / Bluetooth bnep0). */
  async listPhoneIps(serialRaw: string): Promise<PhoneInterface[]> {
    const serial = DeviceExtras.serial(serialRaw);
    const out = await this.run(["-s", serial, "shell", "ip", "-4", "addr", "show"]);
    return parseIpAddr(out);
  }

  /** Switch adbd to TCP mode on this device, then connect to ip:5555.
   *  Used for Wi-Fi, USB-tethering and Bluetooth-PAN transports alike —
   *  the IP differs, the mechanism is adb-over-TCP on a trusted LAN/PAN.
   *  The phone may show an "Allow USB debugging" prompt for the new
   *  transport; the error message tells the user exactly that. */
  async connectTcp(serialRaw: string, ip: string): Promise<{ address: string }> {
    const serial = DeviceExtras.serial(serialRaw);
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error("invalid IP address");
    await this.run(["-s", serial, "tcpip", "5555"]);
    await new Promise((r) => setTimeout(r, 1500));
    let lastOut = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
      lastOut = await this.run(["connect", `${ip}:5555`]).catch((e) => String(e));
      if (/connected/i.test(lastOut)) return { address: `${ip}:5555` };
      await new Promise((r) => setTimeout(r, 1200));
    }
    throw new Error(`adb connect to ${ip}:5555: ${lastOut.trim()} — check the phone for an "Allow USB debugging" prompt and tap Allow (tick "Always allow"), then try again.`);
  }

  /** Reconnect adb-TCP to a previously used IP without switching modes
   *  (Wi-Fi/tether/BT addresses stay valid while the network is up). */
  async connectOnly(ip: string): Promise<{ address: string }> {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error("invalid IP address");
    const out = await this.run(["connect", `${ip}:5555`]).catch((e) => String(e));
    if (!/connected/i.test(out)) throw new Error(`adb connect ${ip}:5555: ${out.trim()}`);
    return { address: `${ip}:5555` };
  }

  /** One live screen frame as PNG bytes (for the in-app mirror view).
   *  exec-out screencap is ~1 fps — enough to see and tap precisely;
   *  the scrcpy window remains the smooth-video transport. */
  async frame(serialRaw: string): Promise<Buffer> {
    const serial = DeviceExtras.serial(serialRaw);
    const { stdout } = await execFileAsync(this.adbPath(), ["-s", serial, "exec-out", "screencap", "-p"], {
      timeout: 20_000, windowsHide: true, maxBuffer: 64_000_000, encoding: "buffer",
    });
    return stdout as Buffer;
  }

  /** One-time grant so the phone app can toggle ADB_ENABLED itself during
   *  native sharing (tutoring apps often refuse to open with debugging on). */
  async grantSecureSettings(serialRaw: string): Promise<void> {
    const serial = DeviceExtras.serial(serialRaw);
    await this.run(["-s", serial, "shell", "pm", "grant", "com.droidlink", "android.permission.WRITE_SECURE_SETTINGS"])
      .catch(() => "");
  }

  /** Toggle USB debugging from the desktop via shell settings (shell user
   *  can write global settings even where pm-granting the app is blocked).
   *  Turning it off drops the ADB session — do this right before native
   *  (MediaProjection) sharing, which itself needs no ADB. */
  async setAdbEnabled(serialRaw: string, on: boolean): Promise<void> {
    const serial = DeviceExtras.serial(serialRaw);
    await this.run(["-s", serial, "shell", "settings", "put", "global", "adb_enabled", on ? "1" : "0"]);
  }

  /** adb forward tcp:<local> -> device tcp:<remote> (USB link to phone app). */
  async forwardPort(serialRaw: string, local: number, remote: number): Promise<void> {
    const serial = DeviceExtras.serial(serialRaw);
    await this.run(["-s", serial, "forward", `tcp:${local}`, `tcp:${remote}`]);
  }
  async removeForward(local: number): Promise<void> {
    await this.run(["forward", "--remove", `tcp:${local}`]).catch(() => "");
  }

  /** Package of the currently foreground activity (for sensitive-app shield). */
  async foregroundPackage(serialRaw: string): Promise<string | null> {
    const serial = DeviceExtras.serial(serialRaw);
    const out = await this.run(["-s", serial, "shell", "dumpsys", "activity", "activities"], 20_000, 4_000_000);
    return parseTopActivity(out);
  }

  /** Phone's primary Wi-Fi IP via the default route (wlan0). */
  async phoneIp(serialRaw: string): Promise<string> {
    const serial = DeviceExtras.serial(serialRaw);
    const out = await this.run(["-s", serial, "shell", "ip", "route", "get", "8.8.8.8"]);
    const src = /src\s+(\d+\.\d+\.\d+\.\d+)/.exec(out)?.[1];
    if (!src) throw new Error("could not determine phone Wi-Fi IP (is Wi-Fi on?)");
    return src;
  }

  /** Switches the USB-connected device to adb-over-TCP and connects to it
   *  over Wi-Fi. Binds on the phone's LAN only — never exposed publicly. */
  async connectWifi(serialRaw: string): Promise<{ address: string }> {
    const serial = DeviceExtras.serial(serialRaw);
    const ip = await this.phoneIp(serial);
    try {
      return await this.connectTcp(serial, ip);
    } catch {
      return this.connectTcp(serial, ip); // one clean retry (adbd sometimes needs a second tcpip switch)
    }
  }

  /** Wireless Debugging pairing (phone shows IP:pairing-port + 6-digit code
   *  under Developer options → Wireless debugging → Pair device with code). */
  async pairWifi(pairAddress: string, code: string): Promise<string> {
    if (!/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(pairAddress)) throw new Error("invalid pairing address (expected IP:port)");
    if (!/^\d{6}$/.test(code)) throw new Error("pairing code must be 6 digits");
    const out = await this.run(["pair", pairAddress, code]);
    return out.trim();
  }

  async disconnectWifi(address: string): Promise<string> {
    if (!/^[A-Za-z0-9._:\-]+$/.test(address)) throw new Error("invalid address");
    const out = await this.run(["disconnect", address]);
    return out.trim();
  }
}
