import type { DeviceInfo } from "@droidlink/shared";

/** Pure parsers for `adb` CLI output — kept separate so they can be unit
 *  tested without a phone attached. */

export type AdbState = DeviceInfo["state"];

export function parseDevicesOutput(out: string): Array<{ serial: string; state: AdbState; model?: string }> {
  const devices: Array<{ serial: string; state: AdbState; model?: string }> = [];
  for (const line of out.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("List of devices")) continue;
    const parts = trimmed.split(/\s+/);
    const serial = parts[0];
    const rawState = parts[1] ?? "";
    const state: AdbState = rawState === "device" || rawState === "unauthorized" || rawState === "offline" ? rawState : "unknown";
    const modelPart = parts.find((p) => p.startsWith("model:"));
    devices.push({ serial, state, model: modelPart ? modelPart.slice(6).replace(/_/g, " ") : undefined });
  }
  return devices;
}

export function parseBattery(out: string): { percent?: number; charging?: boolean } {
  const level = /level:\s*(\d+)/.exec(out)?.[1];
  const status = /status:\s*(\d+)/.exec(out)?.[1];
  return {
    percent: level ? Math.min(100, Math.max(0, parseInt(level, 10))) : undefined,
    // BatteryManager status: 2=charging, 5=full (treat full as charging-complete)
    charging: status ? status === "2" || status === "5" : undefined,
  };
}

export function parseStorage(out: string): { totalBytes?: number; freeBytes?: number } {
  // `df /data` columns: Filesystem 1K-blocks Used Available ...
  for (const line of out.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 4 && /^\d+$/.test(parts[1] ?? "")) {
      const total = parseInt(parts[1], 10) * 1024;
      const free = parseInt(parts[3], 10) * 1024;
      return { totalBytes: total, freeBytes: free };
    }
  }
  return {};
}

export function parseSizeDump(out: string): { width?: number; height?: number } {
  const m = /Override size:\s*(\d+)x(\d+)/.exec(out) ?? /Physical size:\s*(\d+)x(\d+)/.exec(out);
  return m ? { width: parseInt(m[1], 10), height: parseInt(m[2], 10) } : {};
}
