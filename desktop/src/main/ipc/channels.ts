/** IPC channel names — the preload bridge exposes exactly these, nothing else. */
export const IPC = {
  devicesList: "droidlink:devices:list",
  devicesChanged: "droidlink:devices:changed",
  adbStatus: "droidlink:adb:status",
  adbRestart: "droidlink:adb:restart",
  appVersion: "droidlink:app:version",
  filePick: "droidlink:file:pick",
} as const;
