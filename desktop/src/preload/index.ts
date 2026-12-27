import { contextBridge, ipcRenderer } from "electron";
import { IPC } from "../main/ipc/channels.js";
import type { DeviceInfo } from "@droidlink/shared";
import type { MirrorOptions, MirrorState } from "../main/streaming/ScrcpyProvider.js";
import type { ControlKey, ScreenSize } from "../main/adb/RemoteControl.js";
import type { FileEntry, TransferRecord } from "../main/adb/FileTransfer.js";
import type { LinkState } from "../main/link/PhoneLink.js";
export type { LinkState };
import type { ParsedNotification, PhoneInterface } from "../main/adb/parse.js";

export type { FileEntry, TransferRecord, MirrorOptions, MirrorState, ControlKey, ScreenSize, ParsedNotification, PhoneInterface };

/** Minimal, allowlisted preload API (contextIsolation on, nodeIntegration
 *  off in the renderer). No shell, no fs, no arbitrary IPC from the UI.
 *  Every call maps to one fixed IPC channel with a validated payload. */
export interface DroidLinkApi {
  listDevices(): Promise<{ adb: { available: boolean; path: string | null }; devices: DeviceInfo[]; error?: string }>;
  adbStatus(): Promise<{ available: boolean; path: string | null }>;
  restartAdb(): Promise<void>;
  appVersion(): Promise<string>;
  pickFiles(): Promise<string[]>;
  onDevicesChanged(cb: (payload: { devices: DeviceInfo[]; error?: string }) => void): () => void;
  // mirroring
  startMirror(serial: string, opts: MirrorOptions): Promise<MirrorState>;
  stopMirror(): Promise<void>;
  mirrorStatus(): Promise<MirrorState>;
  onMirrorChanged(cb: (s: MirrorState) => void): () => void;
  pickRecordPath(): Promise<string | null>;
  screenshot(serial: string): Promise<{ path: string; bytes: number } | null>;
  screenFrame(serial: string): Promise<string>;
  // remote control (ADB provider)
  controlTap(serial: string, x: number, y: number, size?: ScreenSize): Promise<{ ok: boolean }>;
  controlSwipe(serial: string, fromX: number, fromY: number, toX: number, toY: number, durationMs?: number, size?: ScreenSize): Promise<{ ok: boolean }>;
  controlKey(serial: string, key: ControlKey): Promise<{ ok: boolean }>;
  controlText(serial: string, text: string): Promise<{ ok: boolean }>;
  // files
  listLocal(path: string): Promise<FileEntry[]>;
  listPhone(serial: string, path: string): Promise<FileEntry[]>;
  phoneMkdir(serial: string, path: string): Promise<{ ok: boolean }>;
  phoneRename(serial: string, from: string, to: string): Promise<{ ok: boolean }>;
  phoneDelete(serial: string, path: string): Promise<{ ok: boolean }>;
  transferDownload(serial: string, phonePath: string, localDest: string): Promise<TransferRecord>;
  transferUpload(serial: string, localPath: string, phoneDir: string): Promise<TransferRecord>;
  transferCancel(id: string): Promise<boolean>;
  transferHistory(): Promise<TransferRecord[]>;
  onTransferChanged(cb: (h: TransferRecord[]) => void): () => void;
  // wifi
  wifiConnect(serial: string): Promise<{ address: string }>;
  wifiPair(address: string, code: string): Promise<{ message: string }>;
  wifiDisconnect(address: string): Promise<{ message: string }>;
  // multi-connectivity (USB tethering / Wi-Fi / Bluetooth PAN)
  connPhoneIps(serial: string): Promise<PhoneInterface[]>;
  connConnectTcp(serial: string, ip: string): Promise<{ address: string }>;
  connBtStatus(): Promise<{ devices: Array<{ name: string; status: string }> }>;
  connNetInfo(): Promise<{ adapters: Array<{ name: string; description: string }>; ips: Array<{ alias: string; ip: string }> }>;
  connBtSettings(): Promise<{ ok: boolean }>;
  connConnectOnly(ip: string): Promise<{ address: string }>;
  connSetAdb(serial: string, on: boolean): Promise<{ ok: boolean }>;
  linkRegisterRelay(serverUrl: string, token: string): Promise<{ ok: boolean }>;
  // apps / notifications / clipboard
  appsList(serial: string): Promise<string[]>;
  appsDetailed(serial: string): Promise<Array<{ pkg: string; label: string; realLabel: boolean }>>;
  appsIcon(serial: string, pkg: string): Promise<string | null>;
  appsOpen(serial: string, pkg: string): Promise<{ opened: string }>;
  appInfo(serial: string, pkg: string): Promise<{ packageName: string; versionName?: string; versionCode?: number; apkPath?: string }>;
  notificationsList(serial: string): Promise<ParsedNotification[]>;
  linkConnectTcp(ip: string, token: string, serial?: string): Promise<LinkState>;
  linkConnectRelay(serverUrl: string, token: string): Promise<LinkState>;
  linkDisconnect(): Promise<void>;
  linkSetStreaming(on: boolean): Promise<LinkState>;
  linkStatus(): Promise<LinkState>;
  onLinkChanged(cb: (s: LinkState) => void): () => void;
  onLinkFrame(cb: (f: { dataB64: string; key: boolean }) => void): () => void;
  linkSendClipboard(text: string): Promise<{ ok: boolean }>;
  onSensitiveChanged(cb: (s: { sensitive: boolean; pkg: string | null }) => void): () => void;
  sensitiveSetList(list: string[]): Promise<{ ok: boolean }>;
  linkRequestKeyframe(): Promise<{ ok: boolean }>;
  clipboardRead(): Promise<string>;
  clipboardWrite(text: string): Promise<{ ok: boolean }>;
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
  startMirror: (serial, opts) => ipcRenderer.invoke(IPC.mirrorStart, { serial, opts }),
  stopMirror: () => ipcRenderer.invoke(IPC.mirrorStop),
  mirrorStatus: () => ipcRenderer.invoke(IPC.mirrorStatus),
  onMirrorChanged: (cb) => {
    const listener = (_e: unknown, s: MirrorState) => cb(s);
    ipcRenderer.on(IPC.mirrorChanged, listener as never);
    return () => ipcRenderer.removeListener(IPC.mirrorChanged, listener as never);
  },
  pickRecordPath: () => ipcRenderer.invoke(IPC.mirrorRecordPick),
  screenshot: (serial) => ipcRenderer.invoke(IPC.screenshot, serial),
  screenFrame: (serial) => ipcRenderer.invoke(IPC.screenFrame, serial),
  controlTap: (serial, x, y, size) => ipcRenderer.invoke(IPC.controlTap, { serial, x, y, size }),
  controlSwipe: (serial, fromX, fromY, toX, toY, durationMs, size) => ipcRenderer.invoke(IPC.controlSwipe, { serial, fromX, fromY, toX, toY, durationMs, size }),
  controlKey: (serial, key) => ipcRenderer.invoke(IPC.controlKey, { serial, key }),
  controlText: (serial, text) => ipcRenderer.invoke(IPC.controlText, { serial, text }),
  listLocal: (path) => ipcRenderer.invoke(IPC.localList, path),
  listPhone: (serial, path) => ipcRenderer.invoke(IPC.phoneList, { serial, path }),
  phoneMkdir: (serial, path) => ipcRenderer.invoke(IPC.phoneMkdir, { serial, path }),
  phoneRename: (serial, from, to) => ipcRenderer.invoke(IPC.phoneRename, { serial, from, to }),
  phoneDelete: (serial, path) => ipcRenderer.invoke(IPC.phoneDelete, { serial, path }),
  transferDownload: (serial, phonePath, localDest) => ipcRenderer.invoke(IPC.transferDownload, { serial, phonePath, localDest }),
  transferUpload: (serial, localPath, phoneDir) => ipcRenderer.invoke(IPC.transferUpload, { serial, localPath, phoneDir }),
  transferCancel: (id) => ipcRenderer.invoke(IPC.transferCancel, id),
  transferHistory: () => ipcRenderer.invoke(IPC.transferHistory),
  onTransferChanged: (cb) => {
    const listener = (_e: unknown, h: TransferRecord[]) => cb(h);
    ipcRenderer.on(IPC.transferChanged, listener as never);
    return () => ipcRenderer.removeListener(IPC.transferChanged, listener as never);
  },
  wifiConnect: (serial) => ipcRenderer.invoke(IPC.wifiConnect, serial),
  wifiPair: (address, code) => ipcRenderer.invoke(IPC.wifiPair, { address, code }),
  wifiDisconnect: (address) => ipcRenderer.invoke(IPC.wifiDisconnect, address),
  connPhoneIps: (serial) => ipcRenderer.invoke(IPC.connPhoneIps, serial),
  connConnectTcp: (serial, ip) => ipcRenderer.invoke(IPC.connConnectTcp, { serial, ip }),
  connBtStatus: () => ipcRenderer.invoke(IPC.connBtStatus),
  connNetInfo: () => ipcRenderer.invoke(IPC.connNetInfo),
  connBtSettings: () => ipcRenderer.invoke(IPC.connBtSettings),
  connConnectOnly: (ip) => ipcRenderer.invoke(IPC.connConnectOnly, ip),
  connSetAdb: (serial, on) => ipcRenderer.invoke(IPC.connSetAdb, { serial, on }),
  linkRegisterRelay: (serverUrl, token) => ipcRenderer.invoke(IPC.linkRegisterRelay, { serverUrl, token }),
  appsList: (serial) => ipcRenderer.invoke(IPC.appsList, serial),
  appsDetailed: (serial) => ipcRenderer.invoke(IPC.appsDetailed, serial),
  appsIcon: (serial, pkg) => ipcRenderer.invoke(IPC.appsIcon, { serial, pkg }),
  appsOpen: (serial, pkg) => ipcRenderer.invoke(IPC.appsOpen, { serial, pkg }),
  appInfo: (serial, pkg) => ipcRenderer.invoke(IPC.appInfo, { serial, pkg }),
  notificationsList: (serial) => ipcRenderer.invoke(IPC.notificationsList, serial),
  linkConnectTcp: (ip, token, serial) => ipcRenderer.invoke(IPC.linkConnectTcp, { ip, token, serial }),
  linkConnectRelay: (serverUrl, token) => ipcRenderer.invoke(IPC.linkConnectRelay, { serverUrl, token }),
  linkDisconnect: () => ipcRenderer.invoke(IPC.linkDisconnect),
  linkSetStreaming: (on) => ipcRenderer.invoke(IPC.linkSetStreaming, on),
  linkStatus: () => ipcRenderer.invoke(IPC.linkStatus),
  onLinkChanged: (cb) => {
    const listener = (_e: unknown, s: LinkState) => cb(s);
    ipcRenderer.on(IPC.linkChanged, listener as never);
    return () => ipcRenderer.removeListener(IPC.linkChanged, listener as never);
  },
  onLinkFrame: (cb) => {
    const listener = (_e: unknown, f: { dataB64: string; key: boolean }) => cb(f);
    ipcRenderer.on(IPC.linkFrame, listener as never);
    return () => ipcRenderer.removeListener(IPC.linkFrame, listener as never);
  },
  linkSendClipboard: (text) => ipcRenderer.invoke(IPC.linkSendClipboard, text),
  linkRequestKeyframe: () => ipcRenderer.invoke(IPC.linkRequestKeyframe),
  onSensitiveChanged: (cb) => {
    const listener = (_e: unknown, s: { sensitive: boolean; pkg: string | null }) => cb(s);
    ipcRenderer.on(IPC.sensitiveChanged, listener as never);
    return () => ipcRenderer.removeListener(IPC.sensitiveChanged, listener as never);
  },
  sensitiveSetList: (list) => ipcRenderer.invoke(IPC.sensitiveSetList, JSON.stringify(list)),
  clipboardRead: () => ipcRenderer.invoke(IPC.clipboardRead),
  clipboardWrite: (text) => ipcRenderer.invoke(IPC.clipboardWrite, text),
};

contextBridge.exposeInMainWorld("droidlink", api);
