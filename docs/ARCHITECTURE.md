# DroidLink Architecture

Monorepo (npm workspaces for the JS side; Gradle for Android).

```
DroidLink/
├── android/          Kotlin + Jetpack Compose (com.droidlink)
│   ├── MainActivity.kt          tabs: Home / Pairing / Permissions / Device / Settings
│   ├── device/DeviceInfo.kt     Build/BatteryManager/StatFs snapshots (real values)
│   ├── protocol/Protocol.kt     protocol v1 mirrors of shared TS types
│   └── services/                ScreenCaptureService (foreground, Phase 3 transport),
│                                NotificationService (listener, Phase 7 transport),
│                                DroidLinkAccessibilityService (gesture provider, Phase 4)
├── desktop/          Electron + React + TS + Tailwind 4 + Zustand
│   ├── src/main/adb/            AdbManager, DeviceDetector, pure output parsers
│   ├── src/main/ipc/            channel allowlist
│   ├── src/preload/             minimal contextBridge API
│   └── src/renderer/            pages: Dashboard(real) + later-phase placeholders
├── backend/          Fastify + JWT + WebSocket signaling, Drizzle/Postgres schema
├── shared/           protocol.ts — Zod-validated message envelope + payloads
└── infrastructure/   coturn config; docker-compose: postgres/redis/coturn
```

## Connection transports (by phase)

1. **USB/ADB (Phase 2, done)** — desktop main process runs `adb` via
   `execFile` (arg arrays only). Device info read with `getprop`,
   `dumpsys battery`, `df /data`, `wm size`.
2. **Screen mirroring (Phase 3)** — scrcpy as an external GPL-3.0 transport
   engine first; native path = Android MediaProjection → MediaCodec H.264 →
   WebRTC → Windows `<video>`. Replaceable `StreamingProvider` interface.
3. **Remote control (Phase 4)** — two providers behind one interface:
   ADB `input` provider (USB/Wi-Fi debugging) and the app's Accessibility
   gesture provider (explicit opt-in; can tap/swipe, cannot bypass locks).
4. **Wi-Fi (Phase 6)** — Wireless Debugging pairing (QR + manual code),
   authenticated sessions; same ADB/input/streaming providers.
5. **Internet (Phase 8)** — backend signaling (`/ws/signaling`, JWT-authed,
   protocol-validated) + WebRTC with STUN/TURN (coturn). Media encrypted by
   WebRTC DTLS/SRTP; server only relays signaling (and TURN when NAT forces).

## Data model

PostgreSQL via Drizzle (`backend/src/database/schema.ts`): users, devices,
device_pairings, trusted_devices, sessions, session_events, transfer_records,
user_settings, authentication_tokens. No recordings/files/clipboard on server.

## Build order

Phase 1 foundation → 2 USB detection → 3 mirroring → 4 control → 5 files →
6 Wi-Fi → 7 device mgmt → 8 remote internet → 9 release hardening.
**Status:** 1–7 implemented and verified on a real device (scrcpy transport for 3,
ADB providers for 4–7); 8 signaling/auth/session backend implemented + tested,
native Android WebRTC streaming pending; 9 = signed installers/release hardening.
