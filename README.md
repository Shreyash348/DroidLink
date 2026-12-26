# DroidLink

I built DroidLink because I wanted to control my Android phone from my Windows laptop — mouse, keyboard, files, the lot — without being locked into one company's account or subscription. It connects over USB, Wi-Fi, USB tethering, Bluetooth, or the internet.

There are three parts: a Windows app, an Android app, and a small backend for pairing and internet relay. It also works the other way round — the phone app can show your laptop's screen and control it.

**Status: beta.** I use this daily on my own phone, but it's not finished software yet — expect rough edges and the odd bug, especially with Bluetooth and the newer native video streaming. If something breaks, an issue with your phone model and Android version helps a lot.

## Downloads

You don't need to build anything. Grab the files from the [latest release](https://github.com/Shreyash348/DroidLink/releases):

- `DroidLink.exe` — portable Windows app, just run it
- `DroidLink-Setup.exe` — Windows installer if you prefer one
- `DroidLink.apk` — Android app (allow installs from unknown sources; needs Android 10 or newer)

## Features

- Live screen mirroring with rotate-aware tap/drag/keyboard control in one window
- Smooth native video option (phone MediaCodec → laptop decoder) alongside scrcpy
- Two-panel file manager (browse, upload, download, rename, delete, transfer history)
- Installed-apps drawer with real names and icons, tap to open
- Device dashboard: model, Android version, battery, storage, screen
- On-demand notification view, two-way clipboard, screenshots and recording
- Pair once with a token; reconnect over USB, Wi-Fi, USB tethering, Bluetooth PAN, or the internet relay (auto-reconnect on both sides)
- Laptop screen sharing to the phone app with touch/keyboard control back

## Connecting

1. On the phone, enable **Developer options** (tap Build number 7 times) and **USB debugging**; accept the prompt on first connect.
2. Open DroidLink on the phone, note the pairing token, and start listening (Connect tab).
3. On the laptop, open **Connection Manager → Phone App Link**, enter the token once, and connect by USB, by phone IP (Wi-Fi/tether/Bluetooth), or via internet relay.

Internet mode needs the backend reachable from both devices (see [backend setup](docs/BACKEND_SETUP.md)). Without a public backend the phone and laptop must share a network (router, tether, or Bluetooth PAN).

## Build from source

Requirements: Node.js 20+, JDK 17+, Android SDK (platform 36). Android Studio's bundled JDK works.

```powershell
git clone https://github.com/Shreyash348/DroidLink.git
cd DroidLink
npm install

# Windows app
npm run dev:desktop        # dev mode (Vite + Electron)
npm run build              # production build
npm run pack:win           # portable exe  -> desktop/release
npm run pack:nsis          # installer     -> desktop/release

# Android app
cd android
.\gradlew.bat assembleDebug

# Backend (optional until internet relay is used)
Copy-Item backend\.env.example backend\.env   # set JWT_SECRET
npm run build:shared
npm run dev:backend        # http://127.0.0.1:8787/health
```

Without `DATABASE_URL` the backend runs on an in-memory store (development only). With Docker: `docker compose up -d postgres redis coturn`.

Screen mirroring over USB uses [scrcpy](https://github.com/Genymobile/scrcpy) (GPL-3.0, separate binary — not part of this codebase). Provision it with:

```powershell
desktop\scripts\get-scrcpy.ps1
```

## Project layout

```
android/    Kotlin + Jetpack Compose app
desktop/    Electron + React + TypeScript Windows app
backend/    Node.js + Fastify API and WebSocket signaling
shared/     Wire protocol (Zod schemas, mirrored in Kotlin)
docs/       Architecture, protocol, security, setup guides
scripts/    Smoke and device-verification helpers
```

## Security notes

A few things I was careful about from the start:

- Nothing connects silently. Screen sharing needs your tap on the Android consent dialog, and remote input needs the pairing token.
- The Electron renderer has no Node access (context isolation on, strict CSP, small allowlisted bridge). ADB is always called with argument arrays — inputs are never turned into shell strings.
- Passwords and pairing tokens are stored hashed, access tokens expire quickly, and auth endpoints are rate-limited.
- Some Android limits are out of my control: DRM/secure screens stay black, clipboard reads only work while the app is in front, and notifications show only what Android exposes. Details in [docs/SECURITY.md](docs/SECURITY.md).

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Protocol](docs/PROTOCOL.md) · [Security](docs/SECURITY.md) · [Android setup](docs/ANDROID_SETUP.md) · [Windows setup](docs/WINDOWS_SETUP.md) · [Backend setup](docs/BACKEND_SETUP.md) · [Build instructions](docs/BUILD_INSTRUCTIONS.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)

## License

MIT for the DroidLink code in this repository (see [LICENSE](LICENSE)). scrcpy is a separate GPL-3.0 program, downloaded separately and not included in this source tree.
