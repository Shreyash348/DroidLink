import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { AdbManager } from "./adb/AdbManager.js";
import { DeviceDetector } from "./adb/DeviceDetector.js";
import { IPC } from "./ipc/channels.js";

const here = dirname(fileURLToPath(import.meta.url)); // dist/main (built) or src/main via tsx
const devUrl = process.env.DROIDLINK_DEV_URL; // vite dev server in development
const adb = new AdbManager();
let detector: DeviceDetector | null = null;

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

function registerIpc(win: BrowserWindow) {
  ipcMain.handle(IPC.devicesList, async () => adb.listDevices());
  ipcMain.handle(IPC.adbStatus, async () => adb.status());
  ipcMain.handle(IPC.appVersion, async () => app.getVersion());
  ipcMain.handle(IPC.adbRestart, async () => { await adb.restartServer(); });
  ipcMain.handle(IPC.filePick, async () => {
    const r = await dialog.showOpenDialog(win, { properties: ["openFile", "multiSelections"] });
    return r.canceled ? [] : r.filePaths;
  });
}

app.whenReady().then(() => {
  const win = createWindow();
  registerIpc(win);
  detector = new DeviceDetector(adb, (payload) => {
    if (!win.isDestroyed()) win.webContents.send(IPC.devicesChanged, payload);
  });
  detector.start(3000);
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => {
  detector?.stop();
  if (process.platform !== "darwin") app.quit();
});
