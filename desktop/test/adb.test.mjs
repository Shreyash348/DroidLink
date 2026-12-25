import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDevicesOutput, parseBattery, parseStorage, parseSizeDump } from "../dist/main/adb/parse.js";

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

test("parseSizeDump prefers Override size", () => {
  const r = parseSizeDump("Physical size: 1080x2400\nOverride size: 720x1600\n");
  assert.equal(r.width, 720);
  assert.equal(r.height, 1600);
});
