# Windows app setup

From the repo root: `npm install`, then `npm run dev:desktop`.
Production-style run: `npm run build` + `npm start` (in `desktop/`).

- The app finds `adb` via `DROIDLINK_ADB_PATH`, `ANDROID_HOME` /
  `ANDROID_SDK_ROOT` platform-tools, `%LOCALAPPDATA%\Android\Sdk\platform-tools`,
  bundled `resources/adb`, or PATH. Android Studio installs it by default.
- Packaging: Phase 9 adds signed installers (Electron Forge/Squirrel or NSIS).
  The dev/start path above needs no extra tooling.
- Troubleshooting: see TROUBLESHOOTING.md (unauthorized device, charge-only cable).
