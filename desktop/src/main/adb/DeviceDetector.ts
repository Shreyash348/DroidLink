import { AdbManager } from "./AdbManager.js";
import type { DeviceInfo } from "@droidlink/shared";

/** Poll wrapper around AdbManager: emits the current device list on change
 *  so the renderer (via IPC) can update without hammering adb. */
export class DeviceDetector {
  private timer: NodeJS.Timeout | null = null;
  private lastJson = "";
  constructor(private adb: AdbManager, private onChange: (payload: {
    adb: { available: boolean; path: string | null };
    devices: DeviceInfo[]; error?: string;
  }) => void) {}

  async poll(): Promise<void> {
    const result = await this.adb.listDevices();
    const json = JSON.stringify(result.devices.map((d) => d.serial + d.state + (d.batteryPercent ?? "")));
    if (json !== this.lastJson || result.error) {
      this.lastJson = json;
      this.onChange(result);
    }
  }

  start(intervalMs = 3000): void {
    void this.poll();
    if (!this.timer) this.timer = setInterval(() => void this.poll(), intervalMs);
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
