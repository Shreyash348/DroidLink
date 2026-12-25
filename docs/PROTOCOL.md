# DroidLink Protocol v1

Versioned JSON control messages. Canonical TypeScript/Zod definition:
`shared/src/protocol.ts`; Kotlin mirror: `android/.../protocol/Protocol.kt`.
Keep both in sync when adding fields.

Envelope (every message):

```json
{ "version": 1, "type": "SESSION_START", "requestId": "session-001",
  "deviceId": "paired-device-id", "sessionId": "optional",
  "payload": { "video": true, "audio": false, "control": true } }
```

Types: DEVICE_PAIR, DEVICE_AUTH, DEVICE_INFO, DEVICE_STATUS, SESSION_START,
SESSION_STOP, SESSION_APPROVE, SESSION_REJECT, SCREEN_START, SCREEN_STOP,
INPUT_TOUCH, INPUT_SWIPE, INPUT_KEY, INPUT_NAVIGATION, FILE_LIST,
FILE_UPLOAD_START/CHUNK/COMPLETE, FILE_DOWNLOAD_START/CHUNK/COMPLETE,
FILE_TRANSFER_CANCEL, CLIPBOARD_UPDATE, BATTERY_UPDATE, NOTIFICATION_UPDATE,
CONNECTION_STATUS, ERROR.

Rules:
- Input coordinates are **normalised 0..1** of the phone screen; the receiver
  maps to pixels (rotation-aware). Keys are an enum, never raw shell text.
- File chunks carry `transferId`, `offset`, base64 data and optional SHA-256;
  receivers must verify size/checksum and never expose partial files as done.
- Clipboard payloads are text-only, capped at 100,000 chars.
- Unknown types / invalid payloads are rejected with an ERROR message.
- There is **no arbitrary-command message type** by design.
