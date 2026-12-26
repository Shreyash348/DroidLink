import { create } from "zustand";
import type { DeviceInfo } from "@droidlink/shared";

export type Page =
  | "dashboard" | "mirror" | "files" | "clipboard" | "notifications"
  | "apps" | "device" | "connection" | "history" | "settings";

interface State {
  page: Page;
  devices: DeviceInfo[];
  adb: { available: boolean; path: string | null };
  error?: string;
  loading: boolean;
  version: string;
  setPage(p: Page): void;
  refresh(): Promise<void>;
  init(): void;
}

const api = () => window.droidlink;

export const useStore = create<State>((set, get) => ({
  page: "dashboard",
  devices: [],
  adb: { available: false, path: null },
  loading: true,
  version: "",
  setPage: (page) => set({ page }),
  refresh: async () => {
    const a = api();
    if (!a) { set({ loading: false, error: "DroidLink bridge unavailable (run inside the Electron app, not a plain browser)." }); return; }
    try {
      const r = await a.listDevices();
      set({ devices: r.devices, adb: r.adb, error: r.error, loading: false });
    } catch (e) {
      set({ loading: false, error: e instanceof Error ? e.message : String(e) });
    }
  },
  init: () => {
    void get().refresh();
    void api()?.appVersion().then((v) => set({ version: v })).catch(() => undefined);
    api()?.onDevicesChanged((p) => set({ devices: p.devices, error: p.error, loading: false }));
  },
}));

/** Groups adb transports of the same physical phone (matched by hardware
 *  serial) into one device. Primary = USB if present, else first authorized. */
export interface DeviceGroup { key: string; primary: DeviceInfo; transports: DeviceInfo[] }
export function groupDevices(devices: DeviceInfo[]): DeviceGroup[] {
  const map = new Map<string, DeviceInfo[]>();
  for (const d of devices) {
    const key = d.hardwareSerial || d.serial;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(d);
  }
  return [...map.entries()].map(([key, transports]) => {
    const primary =
      transports.find((t) => t.connectionType === "usb" && t.state === "device") ??
      transports.find((t) => t.state === "device") ??
      transports[0]!;
    return { key, primary, transports };
  });
}

export function fmtBytes(n?: number): string {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1)} ${units[i] ?? "B"}`;
}
