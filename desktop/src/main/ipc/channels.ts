/** IPC channel names — the preload bridge exposes exactly these, nothing else. */
export const IPC = {
  devicesList: "droidlink:devices:list",
  devicesChanged: "droidlink:devices:changed",
  adbStatus: "droidlink:adb:status",
  adbRestart: "droidlink:adb:restart",
  appVersion: "droidlink:app:version",
  filePick: "droidlink:file:pick",
  // Phase 3 mirroring (scrcpy transport)
  mirrorStart: "droidlink:mirror:start",
  mirrorStop: "droidlink:mirror:stop",
  mirrorStatus: "droidlink:mirror:status",
  mirrorChanged: "droidlink:mirror:changed",
  mirrorRecordPick: "droidlink:mirror:record-pick",
  screenshot: "droidlink:device:screenshot",
  // Phase 4 remote control (ADB provider)
  controlTap: "droidlink:control:tap",
  controlSwipe: "droidlink:control:swipe",
  controlKey: "droidlink:control:key",
  controlText: "droidlink:control:text",
  // Phase 5 files
  localList: "droidlink:files:local-list",
  phoneList: "droidlink:files:phone-list",
  phoneMkdir: "droidlink:files:phone-mkdir",
  phoneRename: "droidlink:files:phone-rename",
  phoneDelete: "droidlink:files:phone-delete",
  transferDownload: "droidlink:files:download",
  transferUpload: "droidlink:files:upload",
  transferCancel: "droidlink:files:cancel",
  transferHistory: "droidlink:files:history",
  transferChanged: "droidlink:files:changed",
  // Phase 6 wifi
  wifiConnect: "droidlink:wifi:connect",
  wifiPair: "droidlink:wifi:pair",
  wifiDisconnect: "droidlink:wifi:disconnect",
  // Multi-connectivity: USB / USB-tethering / Wi-Fi / Bluetooth PAN
  connPhoneIps: "droidlink:conn:phone-ips",
  connConnectTcp: "droidlink:conn:connect-tcp",
  connBtStatus: "droidlink:conn:bt-status",
  connBtSettings: "droidlink:conn:bt-settings",
  connNetInfo: "droidlink:conn:net-info",
  // Phase 7 extras + clipboard (Windows side via Electron clipboard)
  appsList: "droidlink:apps:list",
  appInfo: "droidlink:apps:info",
  notificationsList: "droidlink:notifications:list",
  clipboardRead: "droidlink:clipboard:read",
  clipboardWrite: "droidlink:clipboard:write",
} as const;
