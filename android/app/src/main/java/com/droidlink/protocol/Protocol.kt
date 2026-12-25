package com.droidlink.protocol

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Mirror of shared/src/protocol.ts (protocol v1). Keep the two in sync —
 *  see docs/PROTOCOL.md. No arbitrary command string exists in this protocol:
 *  input messages carry normalised coordinates / key enums only. */
const val PROTOCOL_VERSION = 1

@Serializable
enum class MessageType {
    DEVICE_PAIR, DEVICE_AUTH, DEVICE_INFO, DEVICE_STATUS,
    SESSION_START, SESSION_STOP, SESSION_APPROVE, SESSION_REJECT,
    SCREEN_START, SCREEN_STOP,
    INPUT_TOUCH, INPUT_SWIPE, INPUT_KEY, INPUT_NAVIGATION,
    FILE_LIST, FILE_UPLOAD_START, FILE_UPLOAD_CHUNK, FILE_UPLOAD_COMPLETE,
    FILE_DOWNLOAD_START, FILE_DOWNLOAD_CHUNK, FILE_DOWNLOAD_COMPLETE,
    FILE_TRANSFER_CANCEL,
    CLIPBOARD_UPDATE, BATTERY_UPDATE, NOTIFICATION_UPDATE,
    CONNECTION_STATUS, ERROR,
}

@Serializable
data class MessageEnvelope(
    val version: Int = PROTOCOL_VERSION,
    val type: MessageType,
    val requestId: String,
    val sessionId: String? = null,
    val deviceId: String? = null,
    val payloadJson: String = "{}",
)

@Serializable
data class SessionStartPayload(
    val video: Boolean = true,
    val audio: Boolean = false,
    val control: Boolean = false,
    val maxWidth: Int? = null,
    val fps: Int? = null,
    val bitrateMbps: Double? = null,
)

/** Normalised 0f..1f coordinates of the phone screen. */
@Serializable
data class TouchPayload(val x: Float, val y: Float, val action: String)

@Serializable
data class SwipePayload(
    val fromX: Float, val fromY: Float, val toX: Float, val toY: Float,
    val durationMs: Int = 300,
)

@Serializable
data class ClipboardPayload(val text: String, val origin: String) {
    companion object { const val MAX_CHARS = 100_000 }
}

object ProtocolJson {
    val instance = Json { ignoreUnknownKeys = true; encodeDefaults = true }
}
