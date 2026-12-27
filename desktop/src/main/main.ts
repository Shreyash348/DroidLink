import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from "electron";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readdir, stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);

/** Fixed PowerShell queries (no user input ever interpolated) for the
 *  multi-connectivity page: Windows Bluetooth devices + active adapters. */
async function powerShell(script: string): Promise<string> {
  const { stdout } = await execFileAsync("powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { timeout: 20_000, windowsHide: true, maxBuffer: 4_000_000 });
  return stdout;
}
async function btStatus(): Promise<{ devices: Array<{ name: string; status: string }> }> {
  const out = await powerShell(
    "Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Select-Object FriendlyName,Status | ConvertTo-Json -Compress",
  );
  const parsed = out.trim() ? JSON.parse(out) : [];
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return { devices: list.map((d: any) => ({ name: String(d.FriendlyName ?? "?"), status: String(d.Status ?? "?") })) };
}
async function netInfo(): Promise<{ adapters: Array<{ name: string; description: string }>; ips: Array<{ alias: string; ip: string }> }> {
  const out = await powerShell([
    "$a = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up' | Select-Object Name,InterfaceDescription",
    "$i = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' } | Select-Object InterfaceAlias,IPAddress",
    "@{ adapters = @($a); ips = @($i) } | ConvertTo-Json -Compress -Depth 3",
  ].join("; "));
  const j = JSON.parse(out.trim());
  return {
    adapters: (j.adapters ?? []).map((a: any) => ({ name: String(a.Name), description: String(a.InterfaceDescription ?? "") })),
    ips: (j.ips ?? []).map((i: any) => ({ alias: String(i.InterfaceAlias), ip: String(i.IPAddress) })),
  };
}
import { AdbManager } from "./adb/AdbManager.js";
import { DeviceDetector } from "./adb/DeviceDetector.js";
import { RemoteControl, type ControlKey, type ScreenSize } from "./adb/RemoteControl.js";
import { FileTransfer, type FileEntry } from "./adb/FileTransfer.js";
import { DeviceExtras } from "./adb/DeviceExtras.js";
import { ScrcpyProvider, type MirrorOptions } from "./streaming/ScrcpyProvider.js";
import { PhoneLink } from "./link/PhoneLink.js";
import { IPC } from "./ipc/channels.js";
import { isSensitivePackage } from "./adb/parse.js";
import type { DeviceInfo } from "@droidlink/shared";

const here = dirname(fileURLToPath(import.meta.url)); // dist/main (built) or src/main via tsx
const devUrl = process.env.DROIDLINK_DEV_URL; // vite dev server in development
const adb = new AdbManager();
const control = new RemoteControl(adb);
const files = new FileTransfer(adb);
const extras = new DeviceExtras(adb);
const mirror = new ScrcpyProvider();
const phoneLink = new PhoneLink();
let detector: DeviceDetector | null = null;
let lastDevices: DeviceInfo[] = [];
let sensitivePatterns: string[] = [];
let sensitiveTimer: NodeJS.Timeout | null = null;
let sensitiveNow = false;

function str(v: unknown, field: string): string {
  if (typeof v !== "string") throw new Error(`invalid ${field}`);
  return v;
}
function num(v: unknown, field: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`invalid ${field}`);
  return v;
}
function screenSize(v: unknown): ScreenSize | undefined {
  if (v == null) return undefined;
  const o = v as { width?: unknown; height?: unknown };
  return { width: num(o.width, "width"), height: num(o.height, "height") };
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 980, minHeight: 640,
    backgroundColor: "#0b0e14", title: "DroidLink",
    webPreferences: {
      preload: join(here, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // ESM preloads are unsupported in sandboxed renderers (the bridge
      // silently never loads). contextIsolation + nodeIntegration:false +
      // CSP still keep the renderer unable to reach Node/IPC except via
      // the allowlisted preload API.
      sandbox: false,
    },
  });
  // Strict CSP: no remote code, self styles/scripts only (+ vite in dev).
  win.webContents.session.webRequest.onHeadersReceived((details, cb) => {
    const dev = devUrl ? " 'unsafe-inline' http://localhost:* ws://localhost:*" : "";
    cb({ responseHeaders: {
      ...details.responseHeaders,
      "Content-Security-Policy": [`default-src 'self'; script-src 'self'${dev}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'${dev}; object-src 'none'; base-uri 'self'`],
    }});
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.setMenuBarVisibility(false);
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(here, "../renderer/index.html"));
  return win;
}

async function listLocal(dirRaw: string): Promise<FileEntry[]> {
  const { homedir } = await import("node:os");
  const dir = dirRaw || homedir();
  if (/["\n\r]/.test(dir) || dir.length > 1024) throw new Error("invalid local path");
  const st = await stat(dir);
  if (!st.isDirectory()) throw new Error("not a directory");
  const names = await readdir(dir);
  const entries: FileEntry[] = [];
  for (const name of names) {
    try {
      const s = await stat(join(dir, name));
      entries.push({
        name, path: join(dir, name), isDir: s.isDirectory(),
        size: s.isFile() ? s.size : undefined,
        modified: s.mtime.toISOString().slice(0, 16).replace("T", " "),
        kind: "local",
      });
    } catch { /* skip unreadable entries */ }
  }
  return entries.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
}

function registerIpc(win: BrowserWindow) {
  const send = (ch: string, payload: unknown) => { if (!win.isDestroyed()) win.webContents.send(ch, payload); };

  ipcMain.handle(IPC.devicesList, async () => adb.listDevices());
  ipcMain.handle(IPC.adbStatus, async () => adb.status());
  ipcMain.handle(IPC.appVersion, async () => app.getVersion());
  ipcMain.handle(IPC.adbRestart, async () => { await adb.restartServer(); });
  ipcMain.handle(IPC.filePick, async () => {
    const r = await dialog.showOpenDialog(win, { properties: ["openFile", "multiSelections"] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle(IPC.mirrorRecordPick, async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: "droidlink-recording.mp4", filters: [{ name: "MP4 video", extensions: ["mp4"] }] });
    return r.canceled || !r.filePath ? null : r.filePath;
  });
  ipcMain.handle(IPC.screenFrame, async (_e, a: unknown) => {
    const buf = await extras.frame(str(a, "serial"));
    return buf.toString("base64");
  });
  ipcMain.handle(IPC.screenshot, async (_e, a: unknown) => {
    const serial = str(a, "serial");
    const r = await dialog.showSaveDialog(win, { defaultPath: "droidlink-screenshot.png", filters: [{ name: "PNG image", extensions: ["png"] }] });
    if (r.canceled || !r.filePath) return null;
    return extras.screenshot(serial, r.filePath);
  });

  // Mirroring
  mirror.onState((s) => send(IPC.mirrorChanged, s));
  ipcMain.handle(IPC.mirrorStart, async (_e, a: unknown) => {
    const o = a as { serial: string; opts: MirrorOptions };
    const opts: MirrorOptions = {
      maxSize: Math.min(3840, Math.max(0, num(o.opts.maxSize, "maxSize"))),
      maxFps: Math.min(120, Math.max(0, num(o.opts.maxFps, "maxFps"))),
      bitrateMbps: Math.min(40, Math.max(0, num(o.opts.bitrateMbps, "bitrateMbps"))),
      recordPath: o.opts.recordPath ? str(o.opts.recordPath, "recordPath") : undefined,
    };
    return mirror.start(str(o.serial, "serial"), opts);
  });
  ipcMain.handle(IPC.mirrorStop, async () => mirror.stop());
  ipcMain.handle(IPC.mirrorStatus, async () => mirror.status());

  // Remote control
  ipcMain.handle(IPC.controlTap, async (_e, a: unknown) => {
    const o = a as { serial: string; x: number; y: number; size?: unknown };
    await control.tap(str(o.serial, "serial"), num(o.x, "x"), num(o.y, "y"), screenSize(o.size));
    return { ok: true };
  });
  ipcMain.handle(IPC.controlSwipe, async (_e, a: unknown) => {
    const o = a as { serial: string; fromX: number; fromY: number; toX: number; toY: number; durationMs?: number; size?: unknown };
    await control.swipe(str(o.serial, "serial"), num(o.fromX, "fromX"), num(o.fromY, "fromY"), num(o.toX, "toX"), num(o.toY, "toY"), o.durationMs != null ? num(o.durationMs, "durationMs") : 300, screenSize(o.size));
    return { ok: true };
  });
  ipcMain.handle(IPC.controlKey, async (_e, a: unknown) => {
    const o = a as { serial: string; key: ControlKey };
    await control.key(str(o.serial, "serial"), str(o.key, "key") as ControlKey);
    return { ok: true };
  });
  ipcMain.handle(IPC.controlText, async (_e, a: unknown) => {
    const o = a as { serial: string; text: string };
    await control.typeText(str(o.serial, "serial"), str(o.text, "text"));
    return { ok: true };
  });

  // Files
  ipcMain.handle(IPC.localList, async (_e, a: unknown) => listLocal(str(a, "path")));
  ipcMain.handle(IPC.phoneList, async (_e, a: unknown) => {
    const o = a as { serial: string; path: string };
    return files.listPhone(str(o.serial, "serial"), str(o.path, "path"));
  });
  ipcMain.handle(IPC.phoneMkdir, async (_e, a: unknown) => {
    const o = a as { serial: string; path: string };
    await files.phoneMkdir(str(o.serial, "serial"), str(o.path, "path"));
    return { ok: true };
  });
  ipcMain.handle(IPC.phoneRename, async (_e, a: unknown) => {
    const o = a as { serial: string; from: string; to: string };
    await files.phoneRename(str(o.serial, "serial"), str(o.from, "from"), str(o.to, "to"));
    return { ok: true };
  });
  ipcMain.handle(IPC.phoneDelete, async (_e, a: unknown) => {
    const o = a as { serial: string; path: string };
    await files.phoneDelete(str(o.serial, "serial"), str(o.path, "path"));
    return { ok: true };
  });
  ipcMain.handle(IPC.transferDownload, async (_e, a: unknown) => {
    const o = a as { serial: string; phonePath: string; localDest: string };
    const rec = await files.download(str(o.serial, "serial"), str(o.phonePath, "phonePath"), str(o.localDest, "localDest"));
    send(IPC.transferChanged, files.getHistory());
    return rec;
  });
  ipcMain.handle(IPC.transferUpload, async (_e, a: unknown) => {
    const o = a as { serial: string; localPath: string; phoneDir: string };
    const rec = await files.upload(str(o.serial, "serial"), str(o.localPath, "localPath"), str(o.phoneDir, "phoneDir"));
    send(IPC.transferChanged, files.getHistory());
    return rec;
  });
  ipcMain.handle(IPC.transferCancel, async (_e, a: unknown) => files.cancel(str(a, "id")));
  ipcMain.handle(IPC.transferHistory, async () => files.getHistory());

  // Wi-Fi
  ipcMain.handle(IPC.wifiConnect, async (_e, a: unknown) => extras.connectWifi(str(a, "serial")));
  ipcMain.handle(IPC.wifiPair, async (_e, a: unknown) => {
    const o = a as { address: string; code: string };
    return { message: await extras.pairWifi(str(o.address, "address"), str(o.code, "code")) };
  });
  ipcMain.handle(IPC.wifiDisconnect, async (_e, a: unknown) => ({ message: await extras.disconnectWifi(str(a, "address")) }));

  // Multi-connectivity: USB tethering / Wi-Fi / Bluetooth PAN over adb-TCP
  ipcMain.handle(IPC.connPhoneIps, async (_e, a: unknown) => extras.listPhoneIps(str(a, "serial")));
  ipcMain.handle(IPC.connConnectOnly, async (_e, a: unknown) => extras.connectOnly(str(a, "ip")));
  ipcMain.handle(IPC.connSetAdb, async (_e, a: unknown) => {
    const o = a as { serial: string; on: boolean };
    await extras.setAdbEnabled(str(o.serial, "serial"), o.on === true);
    return { ok: true };
  });
  ipcMain.handle(IPC.linkRegisterRelay, async (_e, a: unknown) => {
    const o = a as { serverUrl: string; token: string };
    return phoneLink.registerRelayToken(str(o.serverUrl, "serverUrl"), str(o.token, "token"));
  });
  ipcMain.handle(IPC.connConnectTcp, async (_e, a: unknown) => {
    const o = a as { serial: string; ip: string };
    return extras.connectTcp(str(o.serial, "serial"), str(o.ip, "ip"));
  });
  ipcMain.handle(IPC.connBtStatus, async () => btStatus());
  ipcMain.handle(IPC.connNetInfo, async () => netInfo());
  ipcMain.handle(IPC.connBtSettings, async () => {
    await shell.openExternal("ms-settings:bluetooth");
    return { ok: true };
  });

  // Phone-app link (pair-once): direct TCP (USB forward/LAN/tether/BT-PAN) or internet relay
  phoneLink.onState((s) => send(IPC.linkChanged, s));
  phoneLink.onFrame((f) => send(IPC.linkFrame, f));
  ipcMain.handle(IPC.linkRequestKeyframe, async () => { phoneLink.requestKeyframe(); return { ok: true }; });
  ipcMain.handle(IPC.linkSendClipboard, async (_e, a: unknown) => {
    phoneLink.sendClipboardToPhone(str(a, "text"));
    return { ok: true };
  });
  ipcMain.handle(IPC.linkConnectTcp, async (_e, a: unknown) => {
    const o = a as { ip: string; token: string; serial?: string };
    const ip = str(o.ip, "ip");
    if (ip === "127.0.0.1" && o.serial) {
      await extras.forwardPort(str(o.serial, "serial"), 27184, 27184);
      await extras.grantSecureSettings(str(o.serial, "serial"));
    }
    return phoneLink.connectTcp(ip, str(o.token, "token"));
  });
  ipcMain.handle(IPC.linkConnectRelay, async (_e, a: unknown) => {
    const o = a as { serverUrl: string; token: string };
    return phoneLink.connectRelay(str(o.serverUrl, "serverUrl"), str(o.token, "token"));
  });
  ipcMain.handle(IPC.linkDisconnect, async () => phoneLink.disconnect());
  ipcMain.handle(IPC.linkSetStreaming, async (_e, a: unknown) => phoneLink.setStreaming(a === true));
  ipcMain.handle(IPC.linkStatus, async () => phoneLink.status());

  // Sensitive-app shield: poll foreground package; when a payment/password
  // app is in front, blank the mirror, pause frames and drop remote input.
  ipcMain.handle(IPC.sensitiveSetList, async (_e, a: unknown) => {
    const list = JSON.parse(str(a, "list")) as string[];
    sensitivePatterns = Array.isArray(list) ? list.filter((s) => typeof s === "string" && s.length > 0).slice(0, 100) : [];
    return { ok: true };
  });
  const pollSensitive = async () => {
    const dev = lastDevices.find((d) => d.state === "device");
    if (!dev) {
      if (sensitiveNow) { sensitiveNow = false; phoneLink.setSensitive(false); send(IPC.sensitiveChanged, { sensitive: false, pkg: null }); }
      return;
    }
    try {
      const pkg = await extras.foregroundPackage(dev.serial);
      const sens = isSensitivePackage(pkg, sensitivePatterns);
      if (sens !== sensitiveNow || (sens && pkg)) {
        sensitiveNow = sens;
        phoneLink.setSensitive(sens);
        if (sens && mirror.status().running) mirror.stop();
        send(IPC.sensitiveChanged, { sensitive: sens, pkg });
      }
    } catch { /* phone busy/offline — keep last state */ }
  };
  sensitiveTimer = setInterval(() => void pollSensitive(), 2500);
  void pollSensitive();

  // Apps / notifications / clipboard (Windows clipboard via Electron clipboard module)
  ipcMain.handle(IPC.appsList, async (_e, a: unknown) => extras.listUserApps(str(a, "serial")));
  ipcMain.handle(IPC.appsDetailed, async (_e, a: unknown) => extras.listAppsReal(str(a, "serial")));
  ipcMain.handle(IPC.appsIcon, async (_e, a: unknown) => {
    const o = a as { serial: string; pkg: string };
    return extras.appIcon(str(o.serial, "serial"), str(o.pkg, "pkg"));
  });
  ipcMain.handle(IPC.appsOpen, async (_e, a: unknown) => {
    const o = a as { serial: string; pkg: string };
    return extras.openApp(str(o.serial, "serial"), str(o.pkg, "pkg"));
  });
  ipcMain.handle(IPC.appInfo, async (_e, a: unknown) => {
    const o = a as { serial: string; pkg: string };
    return extras.appInfo(str(o.serial, "serial"), str(o.pkg, "pkg"));
  });
  ipcMain.handle(IPC.notificationsList, async (_e, a: unknown) => extras.listNotifications(str(a, "serial")));
  ipcMain.handle(IPC.clipboardRead, async () => clipboard.readText());
  ipcMain.handle(IPC.clipboardWrite, async (_e, a: unknown) => {
    const text = str(a, "text");
    if (text.length > 500_000) throw new Error("clipboard text too long");
    clipboard.writeText(text);
    return { ok: true };
  });
}

app.whenReady().then(() => {
  const win = createWindow();
  registerIpc(win);
  detector = new DeviceDetector(adb, (payload) => {
    lastDevices = payload.devices;
    if (!win.isDestroyed()) win.webContents.send(IPC.devicesChanged, payload);
  });
  detector.start(3000);
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => {
  if (sensitiveTimer) clearInterval(sensitiveTimer);
  detector?.stop();
  mirror.stop();
  phoneLink.disconnect();
  if (process.platform !== "darwin") app.quit();
});
