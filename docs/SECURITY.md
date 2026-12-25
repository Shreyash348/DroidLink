# DroidLink Security

Implemented (Phases 1–2):
- Explicit consent gates: MediaProjection system dialog per screen session,
  notification-access and accessibility only via Android Settings screens
  opened by the user. Nothing is enabled silently.
- Electron: `contextIsolation: true`, `nodeIntegration: false` (`sandbox: false` because Electron does not support ESM preloads in sandboxed renderers — the bridge would silently never load),
  strict CSP (`default-src 'self'`), `window.open` denied except https → OS browser.
  Preload exposes only `listDevices/adbStatus/restartAdb/appVersion/pickFiles/onDevicesChanged`.
- ADB: `execFile` with fixed argument arrays — user input never becomes a shell
  string; serials validated against `^[A-Za-z0-9._:\-]+$` (≤256 chars) before `-s` use.
  ADB binds localhost (default adb server); the app never exposes port 5037.
- Backend: scrypt password hashing, 15-min JWT access tokens, hashed pairing
  tokens (10-min expiry), in-memory rate limit (100 auth req/min/IP), Zod
  validation on every body and signaling message.
- Android: `allowBackup=false`; accessibility service configured
  `canRetrieveWindowContent=false` (gestures only, reads nothing);
  screen-capture foreground service always shows a notification.
- Signaling channel requires a valid JWT; invalid protocol messages are rejected.

Never implemented (by policy): hidden capture, permission bypass, lockscreen
bypass, silent installs, clipboard/notification collection without opt-in,
public unauthenticated ADB, remote arbitrary command execution.

Production checklist (Phase 9): TLS everywhere, refresh-token rotation +
revocation table (`authentication_tokens`), Drizzle migrations against
Postgres, TURN credentials short-lived (TURN REST API), pen-test, signed builds.
