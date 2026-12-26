import { z } from "zod";

/** DroidLink wire protocol v1 — see docs/PROTOCOL.md. Every control message
 *  carries version, type, requestId, optional sessionId/deviceId and a payload.
 *  Payloads are validated per-type; unknown types and arbitrary command
 *  strings are rejected by design. */
export const PROTOCOL_VERSION = 1 as const;

export const MessageType = z.enum([
  "DEVICE_PAIR", "DEVICE_AUTH", "DEVICE_INFO", "DEVICE_STATUS",
  "SESSION_START", "SESSION_STOP", "SESSION_APPROVE", "SESSION_REJECT",
  "SCREEN_START", "SCREEN_STOP",
  "INPUT_TOUCH", "INPUT_SWIPE", "INPUT_KEY", "INPUT_NAVIGATION",
  "FILE_LIST", "FILE_UPLOAD_START", "FILE_UPLOAD_CHUNK", "FILE_UPLOAD_COMPLETE",
  "FILE_DOWNLOAD_START", "FILE_DOWNLOAD_CHUNK", "FILE_DOWNLOAD_COMPLETE",
  "FILE_TRANSFER_CANCEL",
  "CLIPBOARD_UPDATE", "BATTERY_UPDATE", "NOTIFICATION_UPDATE",
  "CONNECTION_STATUS", "ERROR",
]);
export type MessageType = z.infer<typeof MessageType>;

export const MessageEnvelope = z.object({
  version: z.literal(PROTOCOL_VERSION),
  type: MessageType,
  requestId: z.string().min(1).max(128),
  sessionId: z.string().max(128).optional(),
  deviceId: z.string().max(256).optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
});
export type MessageEnvelope = z.infer<typeof MessageEnvelope>;

export const SessionStartPayload = z.object({
  video: z.boolean().default(true),
  audio: z.boolean().default(false),
  control: z.boolean().default(false),
  maxWidth: z.number().int().min(240).max(3840).optional(),
  fps: z.number().int().min(5).max(120).optional(),
  bitrateMbps: z.number().min(0.5).max(40).optional(),
});
export type SessionStartPayload = z.infer<typeof SessionStartPayload>;

export const TouchPayload = z.object({
  x: z.number().min(0).max(1), // normalised 0..1 of the phone screen
  y: z.number().min(0).max(1),
  action: z.enum(["down", "up", "move"]),
});
export const SwipePayload = z.object({
  fromX: z.number().min(0).max(1), fromY: z.number().min(0).max(1),
  toX: z.number().min(0).max(1), toY: z.number().min(0).max(1),
  durationMs: z.number().int().min(50).max(5000).default(300),
});
export const KeyPayload = z.object({
  key: z.enum(["ENTER", "BACKSPACE", "ESCAPE", "ARROW_UP", "ARROW_DOWN",
    "ARROW_LEFT", "ARROW_RIGHT", "TAB", "DELETE", "HOME"]),
  text: z.string().max(64).optional(),
});
export const ClipboardPayload = z.object({
  text: z.string().max(100_000),
  origin: z.enum(["desktop", "android"]),
});
export const FileChunkPayload = z.object({
  transferId: z.string().min(1).max(128),
  offset: z.number().int().nonnegative(),
  dataBase64: z.string().max(1_500_000),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

export type DeviceConnectionType = "usb" | "wifi" | "internet";
export interface DeviceInfo {
  serial: string;
  /** Hardware serial (ro.serialno) — identical across USB/Wi-Fi/tether
   *  transports of the same phone; used to group transports into one device. */
  hardwareSerial?: string;
  model: string;
  manufacturer: string;
  androidVersion: string;
  apiLevel?: number;
  batteryPercent?: number;
  charging?: boolean;
  storageFreeBytes?: number;
  storageTotalBytes?: number;
  screenWidth?: number;
  screenHeight?: number;
  connectionType: DeviceConnectionType;
  state: "device" | "unauthorized" | "offline" | "unknown";
}
