# DroidLink

Independent Android → Windows remote-access & device-management platform
(screen mirroring, remote control, file transfer, clipboard/notification sync
and device info) over USB, Wi-Fi and the internet. Inspired by AirDroid,
AnyDesk, scrcpy and Chrome Remote Desktop — own identity, protocol and code.

> **Status: Phases 1–7 working against a real phone; Phase 8 transport plumbing done.**
> - **Mirror (3):** real-time H.264 via the scrcpy transport engine (separate GPL-3.0 binary,
>   `desktop/scripts/get-scrcpy.ps1`) + screenshot/recording options. Native MediaProjection/WebRTC still to come.
> - **Control (4):** ADB input provider — normalised tap/swipe pad, D-pad, keys, typed text.
> - **Files (5):** two-panel manager over ADB (browse/mkdir/rename/delete, upload/download + history).
> - **Wi-Fi (6):** one-click adb-over-TCP connect + Wireless Debugging pairing by code.
> - **Device mgmt (7):** battery/storage/info, installed apps + versions, on-demand notifications,
>   Windows clipboard read/write + type-to-phone (phone→PC clipboard is blocked by ColorOS; arrives via the Android-app channel).
> - **Remote (8):** backend auth/devices/sessions + JWT signaling relay are tested; native Android WebRTC streaming is the remaining step.
> Verified live on an OPPO CPH2495 (Android 15): see `scripts/verify-phone.mjs`.

## Layout

| Folder | What |
|---|---|
| `android/` | Kotlin + Jetpack Compose app (`com.droidlink`, minSdk 29 = Android 10+) |
| `desktop/` | Electron + React + TypeScript Windows app (premium dark UI) |
| `backend/` | Node.js + TypeScript + Fastify API + WebSocket signaling |
| `shared/` | Versioned wire protocol (Zod schemas) used by backend/desktop; mirrored in Kotlin |
| `infrastructure/`, `docker-compose.yml` | PostgreSQL, Redis, coturn (TURN) |
| `docs/` | Architecture, protocol, security, setup & troubleshooting |
| `scripts/` | Dev/smoke helpers |

## Release files (single-file builds)

| File | What |
|---|---|
| `release/DroidLink.exe` | Portable Windows app (115 MB): Electron UI + all components + bundled scrcpy. No install needed — double-click and run. Build: `npm run pack:win` in `desktop/` (needs `desktop/resources/scrcpy` from `scripts/get-scrcpy.ps1`) |
| `release/DroidLink.apk` | Android app (60 MB debug APK with all components: dashboard, pairing, permissions, services). Build: `cd android && .\gradlew.bat assembleDebug` |

Connectivity modes (Connection Manager page): **USB**, **USB tethering** (rndis IP),
**Wi-Fi** (adb-over-TCP + Wireless Debugging pairing), **Bluetooth PAN** (pair in Windows,
enable Bluetooth tethering on the phone, connect to its bnep IP).

**Android app = laptop-centric (same theme/settings as Windows):** pair once with a token
(persisted on the phone), then connect over USB (adb forward), Wi-Fi/tether/BT-PAN (LAN IP),
or the internet relay (backend). The phone app shows the **laptop's live screen** and sends
tap/drag/key/text input back to Windows — the reverse direction of the Windows mirror page.
No phone-settings screens; everything is laptop connection, laptop screen, and shared settings.

## Quick start

Prereqs: Node 20+, JDK 17+ (Android Studio's bundled JBR works), Android SDK
with `platform-tools` (adb), optionally Docker.

```powershell
cd DroidLink
npm install            # workspaces: shared, backend, desktop

# 1) Windows app (detects your phone over USB automatically)
npm run dev:desktop    # builds main/preload, starts Vite, launches Electron

# 2) Backend (optional until Phase 8; runs on in-memory store w/o DATABASE_URL)
Copy-Item backend\.env.example backend\.env   # then set a real JWT_SECRET
npm run build:shared
npm run dev:backend    # http://127.0.0.1:8787/health

# 3) Android app
cd android
.\gradlew.bat assembleDebug
#    then install app\build\outputs\apk\debug\app-debug.apk
#    (or open the android/ folder in Android Studio)
```

Verify everything:

```powershell
npm run build          # shared + backend + desktop (renderer + main/preload)
npm run test:adb       # unit tests for the ADB output parsers
npm run smoke:backend  # boots backend, exercises auth/pairing/sessions
cd android; .\gradlew.bat assembleDebug
```

## Connecting your phone (USB, works today)

1. Enable **Developer options** (tap Build number 7×) and **USB debugging**.
2. Plug in a USB **data** cable; tap **Allow** on the phone's prompt.
3. Open the Windows app — the phone appears on the Dashboard with model,
   Android version, battery and storage read live over ADB. Unauthorized
   devices show guidance instead of a fake "connected".

ADB location: `DROIDLINK_ADB_PATH` env, else `ANDROID_HOME`/`ANDROID_SDK_ROOT`
platform-tools, else `%LOCALAPPDATA%\Android\Sdk\platform-tools`, else PATH.

## Docs

[Architecture](docs/ARCHITECTURE.md) · [Protocol](docs/PROTOCOL.md) ·
[Security](docs/SECURITY.md) · [Android setup](docs/ANDROID_SETUP.md) ·
[Windows setup](docs/WINDOWS_SETUP.md) · [Backend setup](docs/BACKEND_SETUP.md) ·
[Build instructions](docs/BUILD_INSTRUCTIONS.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)

## Security posture (summary)

- Explicit user consent for screen capture (system dialog), notification
  access and accessibility — never silent, never bypassed.
- Electron: `contextIsolation`, sandbox on, `nodeIntegration` off, strict CSP,
  allowlisted preload IPC only.
- ADB via `execFile` arg arrays (no shell strings), serials validated,
  ADB stays on localhost — never exposed to the internet.
- Short-lived JWTs, hashed pairing tokens/passwords, rate-limited auth.
- See [docs/SECURITY.md](docs/SECURITY.md) for the full list.
