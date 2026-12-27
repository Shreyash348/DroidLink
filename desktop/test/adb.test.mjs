import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDevicesOutput, parseBattery, parseStorage, parseSizeDump, parseLsLa, parsePackages, parseNotifications, parseIpAddr, prettyAppName, parseTopActivity, isSensitivePackage } from "../dist/main/adb/parse.js";

test("parseDevicesOutput handles authorized + unauthorized", () => {
  const out = "List of devices attached\nR58M30ABCDE\tdevice usb:1-2 product:redfin model:Pixel_5 device:redfin transport_id:1\nRZ8A123\tunauthorized usb:1-3\n\n";
  const d = parseDevicesOutput(out);
  assert.equal(d.length, 2);
  assert.equal(d[0].state, "device");
  assert.equal(d[0].model, "Pixel 5");
  assert.equal(d[1].state, "unauthorized");
});

test("parseBattery", () => {
  const r = parseBattery("  status: 2\n  level: 87\n  AC powered: true\n");
  assert.equal(r.percent, 87);
  assert.equal(r.charging, true);
});

test("parseStorage (df 1K-blocks)", () => {
  const r = parseStorage("Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-3 100000000 60000000 40000000 60% /data\n");
  assert.equal(r.totalBytes, 100000000 * 1024);
  assert.equal(r.freeBytes, 40000000 * 1024);
});

test("parseLsLa handles names with spaces and dirs", () => {
  const out = "total 8\ndrwxrwx--- 4 media_rw media_rw 3452 2026-09-20 18:50 DCIM\n-rw-rw---- 1 media_rw media_rw 628702 2026-12-03 07:44 my file (1).mp4\n";
  const e = parseLsLa(out, "/sdcard/Download");
  assert.equal(e.length, 2);
  assert.equal(e[0].isDir, true);
  assert.equal(e[1].name, "my file (1).mp4");
  assert.equal(e[1].size, 628702);
  assert.equal(e[1].path, "/sdcard/Download/my file (1).mp4");
});

test("parsePackages + parseNotifications", () => {
  assert.deepEqual(parsePackages("package:com.a.b\npackage:com.c\n"), ["com.a.b", "com.c"]);
  const dump = "NotificationRecord(0x1: pkg=com.example.app user=UserHandle{0} id=1\n      tickerText=Hello there\n            extras={\n                android.title=String (My Title)\n                android.text=String (Body text)\n            }\n";
  const n = parseNotifications(dump);
  assert.equal(n.length, 1);
  assert.equal(n[0].pkg, "com.example.app");
  assert.equal(n[0].title, "My Title");
  assert.equal(n[0].text, "Body text");
});

test("parseIpAddr classifies wifi / usb-tether / bluetooth interfaces", () => {
  const out = "1: lo: <LOOPBACK> mtu 65536\n    inet 127.0.0.1/8 scope host lo\n37: wlan0: <BROADCAST,UP> mtu 1500\n    inet 192.168.0.228/24 brd 192.168.0.255 scope global wlan0\n55: rndis0: <BROADCAST,UP> mtu 1500\n    inet 10.65.3.150/24 brd 10.65.3.255 scope global rndis0\n60: bnep0: <BROADCAST,UP> mtu 1500\n    inet 192.168.44.245/24 scope global bnep0\n";
  const ifs = parseIpAddr(out);
  assert.equal(ifs.length, 3);
  assert.equal(ifs[0].kind, "wifi");
  assert.equal(ifs[1].kind, "usb-tether");
  assert.equal(ifs[1].ip, "10.65.3.150");
  assert.equal(ifs[2].kind, "bluetooth");
});

test("prettyAppName turns package addresses into display names", () => {
  assert.equal(prettyAppName("com.android.chrome"), "Chrome");
  assert.equal(prettyAppName("org.telegram.messenger"), "Telegram Messenger");
  assert.equal(prettyAppName("com.heytap.browser"), "Heytap Browser");
  assert.equal(prettyAppName("com.google.android.youtube"), "Youtube");
  assert.equal(prettyAppName("advanced.scientific.calculator.calc991.plus"), "Scientific Calculator Calc991");
});

test("parseTopActivity + sensitive shield patterns", () => {
  const out = "    topResumedActivity=ActivityRecord{abc u0 co.diy14.ewmps/co.classplus.app.ui.student.home.StudentHomeActivity t488}\n";
  assert.equal(parseTopActivity(out), "co.diy14.ewmps");
  assert.equal(isSensitivePackage("com.phonepe.app"), true);
  assert.equal(isSensitivePackage("net.one97.paytm"), true);
  assert.equal(isSensitivePackage("com.miui.passwords"), true);
  assert.equal(isSensitivePackage("co.diy14.ewmps"), false);
  assert.equal(isSensitivePackage("com.example.mybankapp"), true);
  assert.equal(isSensitivePackage(null), false);
});

test("parseSizeDump prefers Override size", () => {
  const r = parseSizeDump("Physical size: 1080x2400\nOverride size: 720x1600\n");
  assert.equal(r.width, 720);
  assert.equal(r.height, 1600);
});
