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

/** Parses toybox `ls -la` lines (ColourOS/AOSP):
 *  -rw-rw---- 1 media_rw media_rw 628702 2026-12-03 07:44 name with spaces.mp4 */
export function parseLsLa(out: string, basePath: string): Array<{ name: string; path: string; isDir: boolean; size?: number; modified?: string }> {
  const entries: Array<{ name: string; path: string; isDir: boolean; size?: number; modified?: string }> = [];
  for (const line of out.split(/\r?\n/)) {
    if (!line || line.startsWith("total ")) continue;
    const m = /^([dl\-])([rwx\-]{9})\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s+(.+)$/.exec(line.trim());
    if (!m) continue;
    const name = m[6]!.trim();
    entries.push({
      name,
      path: basePath.endsWith("/") ? basePath + name : `${basePath}/${name}`,
      isDir: m[1] === "d",
      size: m[1] === "-" ? parseInt(m[3]!, 10) : undefined,
      modified: `${m[4]} ${m[5]}`,
    });
  }
  return entries;
}

/** Human name from a package id, since dumpsys exposes no resolved label on
 *  many ROMs: com.android.chrome -> "Chrome", org.telegram.messenger ->
 *  "Telegram Messenger", com.heytap.browser -> "Heytap Browser". */
export function prettyAppName(pkg: string): string {
  const genericLead = new Set(["com", "org", "net", "io", "co", "me", "app", "dev", "in", "ai", "android"]);
  const genericTail = new Set(["plus", "pro", "free", "lite", "hd"]);
  const parts = pkg.toLowerCase().split(".").filter(Boolean);
  while (parts.length > 1 && genericLead.has(parts[0]!)) parts.shift();
  if (parts.length > 2 && parts[0] === "google" && parts[1] === "android") parts.splice(0, 2);
  if (parts.length >= 3) for (let i = parts.length - 1; i >= 0; i--) if (parts[i] === "android" || (i === 0 && parts[i] === "apps")) parts.splice(i, 1);
  while (parts.length > 1 && genericTail.has(parts[parts.length - 1]!)) parts.pop();
  const meaningful = parts.slice(-3);
  const titled = meaningful.map((p) => {
    const spaced = p.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").trim();
    return spaced.split(/\s+/).map((w) => (w.length > 1 ? w[0]!.toUpperCase() + w.slice(1) : w.toUpperCase())).join(" ");
  });
  return titled.join(" ") || pkg;
}

export function parsePackages(out: string): string[] {
  return out.split(/\r?\n/).map((l) => l.trim().replace(/^package:/, "")).filter(Boolean);
}

export interface ParsedNotification { pkg: string; title: string; text: string; ticker?: string }

/** Parses `dumpsys notification --noredact` NotificationRecord blocks.
 *  Only text the OS exposes to the shell user is returned; sensitive
 *  content redaction by Android is respected (we never bypass it). */
export function parseNotifications(out: string): ParsedNotification[] {
  const results: ParsedNotification[] = [];
  const blocks = out.split("NotificationRecord(").slice(1);
  for (const block of blocks) {
    const pkg = /pkg=([A-Za-z0-9._]+)/.exec(block)?.[1] ?? "unknown";
    const title = /android\.title=String \(([^)]*)\)/.exec(block)?.[1] ?? "";
    const text = /android\.text=String \(([^)]*)\)/.exec(block)?.[1] ?? "";
    const ticker = /tickerText=([^\n]+)/.exec(block)?.[1]?.trim();
    if (title || text || ticker) results.push({ pkg, title: title || ticker || "", text, ticker: ticker || undefined });
  }
  return results;
}

export interface PhoneInterface { iface: string; ip: string; kind: "wifi" | "usb-tether" | "bluetooth" | "other" }

/** Parses `ip -4 addr show` on Android: wlan0 (Wi-Fi), rndis0 (USB tethering),
 *  bnep0 (Bluetooth PAN tethering). Loopback/link-local are skipped. */
export function parseIpAddr(out: string): PhoneInterface[] {
  const results: PhoneInterface[] = [];
  let current = "";
  for (const line of out.split(/\r?\n/)) {
    const head = /^\d+:\s+([^:@\s]+)/.exec(line);
    if (head) { current = head[1]!.replace(/@.*$/, ""); continue; }
    const inet = /inet\s+(\d+\.\d+\.\d+\.\d+)\/\d+/.exec(line);
    if (inet && current && current !== "lo") {
      const ip = inet[1]!;
      if (ip.startsWith("169.254.") || ip === "0.0.0.0") continue;
      const kind: PhoneInterface["kind"] =
        current === "wlan0" || current.startsWith("wlan") ? "wifi" :
        current === "rndis0" || current.startsWith("rndis") || current.startsWith("usb") ? "usb-tether" :
        current.startsWith("bnep") || current.startsWith("bt") ? "bluetooth" : "other";
      results.push({ iface: current, ip, kind });
    }
  }
  return results;
}

/** Extracts the foreground package from `dumpsys activity activities`. */
export function parseTopActivity(out: string): string | null {
  const m = /topResumedActivity=[^\n]*?\s([A-Za-z0-9._]+)\//.exec(out) ?? /mResumedActivity=[^\n]*?\s([A-Za-z0-9._]+)\//.exec(out);
  return m ? m[1]! : null;
}

/** Default sensitive-app patterns (package substrings): payment, banking,
 *  wallet, password-manager and authenticator apps. Users can extend the
 *  list in Settings; matching is substring-based on the package name. */
export const DEFAULT_SENSITIVE_PATTERNS = [
  "pay", "bank", "wallet", "upi", "bhim", "phonepe", "paytm", "one97",
  "cred", "slice", "fampay", "jupiter", "tez", "gpay", "crypto",
  "password", "keeper", "bitwarden", "1password", "lastpass", "authy", "authenticator",
];

export function isSensitivePackage(pkg: string | null, extraPatterns: string[] = []): boolean {
  if (!pkg) return false;
  const hay = pkg.toLowerCase();
  const patterns = [...DEFAULT_SENSITIVE_PATTERNS, ...extraPatterns.map((p) => p.toLowerCase())];
  return patterns.some((p) => p && hay.includes(p));
}

export function parseSizeDump(out: string): { width?: number; height?: number } {
  const m = /Override size:\s*(\d+)x(\d+)/.exec(out) ?? /Physical size:\s*(\d+)x(\d+)/.exec(out);
  return m ? { width: parseInt(m[1], 10), height: parseInt(m[2], 10) } : {};
}
