// Real-device integration check against the compiled desktop main-process
// services (same code paths the Electron UI calls over IPC).
// Usage: npm run build && node scripts/verify-phone.mjs [--wifi]
import { AdbManager } from "../desktop/dist/main/adb/AdbManager.js";
import { RemoteControl } from "../desktop/dist/main/adb/RemoteControl.js";
import { FileTransfer } from "../desktop/dist/main/adb/FileTransfer.js";
import { DeviceExtras } from "../desktop/dist/main/adb/DeviceExtras.js";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const adb = new AdbManager();
const control = new RemoteControl(adb);
const files = new FileTransfer(adb);
const extras = new DeviceExtras(adb);
const log = (label, val) => console.log(`${label}: ${typeof val === "object" ? JSON.stringify(val) : val}`);

const { devices, error } = await adb.listDevices();
log("devices", devices.map((d) => `${d.model} ${d.state} ${d.connectionType} battery=${d.batteryPercent}% android=${d.androidVersion}`));
const dev = devices.find((d) => d.state === "device");
if (!dev) { console.error("NO AUTHORIZED DEVICE", error ?? ""); process.exit(1); }
const serial = dev.serial;

const downloadDir = await files.listPhone(serial, "/sdcard/Download");
log("phone /sdcard/Download entries", downloadDir.length);
const someFile = downloadDir.find((e) => !e.isDir && e.size && e.size < 5_000_000);
log("smallest sample file", someFile?.name);

const apps = await extras.listUserApps(serial);
log("user apps count", apps.length);
if (apps[0]) log(`appInfo ${apps[0]}`, await extras.appInfo(serial, apps[0]));

const notifs = await extras.listNotifications(serial);
log("active notifications", notifs.length);
for (const n of notifs.slice(0, 3)) log("  notif", `${n.pkg} | ${n.title} | ${n.text?.slice(0, 60)}`);

const shotPath = join(homedir(), "Downloads", "droidlink-verify-screenshot.png");
const shot = await extras.screenshot(serial, shotPath);
log("screenshot", `${shotPath} (${shot.bytes} bytes)`);

let transferResult = "skipped (no small file)";
if (someFile) {
  const dest = join(homedir(), "Downloads", `droidlink-verify-${someFile.name}`);
  const rec = await files.download(serial, someFile.path, dest);
  const st = await stat(dest).catch(() => null);
  transferResult = `download ${rec.state} -> ${dest} (${st?.size ?? "?"} bytes)`;
  log("transfer", transferResult);
  const up = await files.upload(serial, dest, "/sdcard/Download/DroidLinkTest");
  log("upload-back", `${up.state} -> /sdcard/Download/DroidLinkTest/${someFile.name} ${up.error ?? ""}`);
}

await control.key(serial, "HOME");
log("control", "HOME keyevent sent OK");

if (process.argv.includes("--wifi")) {
  const w = await extras.connectWifi(serial);
  log("wifi connect", w.address);
  await new Promise((r) => setTimeout(r, 1500));
  const after = await adb.listDevices();
  log("devices after wifi", after.devices.map((d) => `${d.serial} ${d.state} ${d.connectionType}`));
}

log("history", files.getHistory().map((r) => `${r.direction}:${r.state}:${r.fileName}`).join(", ") || "(none)");
console.log("VERIFY DONE");
