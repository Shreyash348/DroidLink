import { contextBridge, ipcRenderer } from "electron";
import { IPC } from "../main/ipc/channels.js";
import type { DeviceInfo } from "@droidlink/shared";

/** Minimal, allowlisted preload API (contextIsolation on, nodeIntegration
 *  off in the renderer). No shell, no fs, no arbitrary IPC from the UI. */
export interface DroidLinkApi {
  listDevices(): Promise<{ adb: { available: boolean; path: string | null }; devices: DeviceInfo[]; error?: string }>;
  adbStatus(): Promise<{ available: boolean; path: string | null }>;
  restartAdb(): Promise<void>;
  appVersion(): Promise<string>;
  pickFiles(): Promise<string[]>;
  onDevicesChanged(cb: (payload: { devices: DeviceInfo[]; error?: string }) => void): () => void;
}

const api: DroidLinkApi = {
  listDevices: () => ipcRenderer.invoke(IPC.devicesList),
  adbStatus: () => ipcRenderer.invoke(IPC.adbStatus),
  restartAdb: () => ipcRenderer.invoke(IPC.adbRestart),
  appVersion: () => ipcRenderer.invoke(IPC.appVersion),
  pickFiles: () => ipcRenderer.invoke(IPC.filePick),
  onDevicesChanged: (cb) => {
    const listener = (_e: unknown, payload: { devices: DeviceInfo[]; error?: string }) => cb(payload);
    ipcRenderer.on(IPC.devicesChanged, listener as never);
    return () => ipcRenderer.removeListener(IPC.devicesChanged, listener as never);
  },
};

contextBridge.exposeInMainWorld("droidlink", api);
