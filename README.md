# DroidLink

Independent Android → Windows remote-access & device-management platform
(screen mirroring, remote control, file transfer, clipboard/notification sync
and device info) over USB, Wi-Fi and the internet. Inspired by AirDroid,
AnyDesk, scrcpy and Chrome Remote Desktop — own identity, protocol and code.

> **Status: Phase 1 (foundation) + Phase 2 (USB/ADB detection) — working.**
> Later phases (mirroring, control, files, Wi-Fi, remote/WebRTC) are stubbed
> honestly in the UI as labelled placeholders until their phase lands.
> No screen/clipboard/notification content leaves the phone in this build.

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
