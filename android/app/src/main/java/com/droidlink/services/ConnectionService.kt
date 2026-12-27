package com.droidlink.services

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.droidlink.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.TimeUnit

/** Shared state read by the Compose UI. The service is the single owner. */
object LinkState {
    val status = MutableStateFlow("Not connected")
    val transport = MutableStateFlow("none") // usb | wifi | internet
    val connected = MutableStateFlow(false)
    val relayOn = MutableStateFlow(false)
    val capturing = MutableStateFlow(false)
    val latestFrame = MutableStateFlow<android.graphics.Bitmap?>(null)
    val lastInput = MutableStateFlow("")
}

/** Phone-side link service (pair-once, all transports):
 *  - Direct TCP server on 0.0.0.0:27184 — reached over USB via `adb forward`
 *    (loopback), over Wi-Fi/USB-tether/Bluetooth-PAN via the phone's LAN IP.
 *    First line must be AUTH with the persisted pairing token.
 *  - Internet relay: outbound WebSocket to the DroidLink signaling backend
 *    (token-authed); frames/control are relayed the same way.
 * Laptop -> phone: FRAME messages (laptop screen PNG/JPEG base64).
 * Phone -> laptop: INPUT_TOUCH / INPUT_KEY / INPUT_TEXT (normalised). */
class ConnectionService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var running = false
    private var server: ServerSocket? = null
    @Volatile private var client: Socket? = null
    @Volatile private var outWriter: java.io.BufferedWriter? = null
    private var relayWs: WebSocket? = null
    // native capture (Phase 3)
    private var projection: MediaProjection? = null
    private var codec: MediaCodec? = null
    private var virtualDisplay: VirtualDisplay? = null
    @Volatile private var captureRunning = false
    @Volatile private var configBytes: ByteArray? = null
    @Volatile private var frameCounter = 0
    private var prefsToken: String = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(NOTIF_ID, buildNotification())
        prefsToken = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_TOKEN, "") ?: ""
        if (!running) {
            running = true
            scope.launch { serveTcp() }
        }
        intent?.getStringExtra(EXTRA_RELAY_URL)?.let { url ->
            if (url.isNotBlank()) scope.launch { connectRelay(url) }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        stopCapture()
        running = false
        LinkState.connected.value = false
        LinkState.relayOn.value = false
        LinkState.transport.value = "none"
        LinkState.status.value = "Not connected"
        try { server?.close() } catch (_: Exception) {}
        try { client?.close() } catch (_: Exception) {}
        relayWs?.close(1000, "stop")
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        val id = "laptop_link"
        if (manager.getNotificationChannel(id) == null) {
            manager.createNotificationChannel(NotificationChannel(id, "Laptop link", NotificationManager.IMPORTANCE_LOW))
        }
        return NotificationCompat.Builder(this, id)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("DroidLink is connected for laptop sharing")
            .setContentText("Your laptop can send its screen and receive input only with your pairing token.")
            .setOngoing(true)
            .build()
    }

    private fun serveTcp() {
        try {
            val srv = ServerSocket()
            srv.reuseAddress = true
            srv.bind(InetSocketAddress(PORT))
            server = srv
            LinkState.status.value = "Listening on port $PORT (USB forward / Wi-Fi / tether / BT-PAN)"
            while (running) {
                val sock = try { srv.accept() } catch (_: Exception) { break }
                scope.launch { handleClient(sock) }
            }
        } catch (e: Exception) {
            LinkState.status.value = "Listen failed: ${e.message}"
        }
    }

    private fun handleClient(sock: Socket) {
        var authed = false
        try {
            val reader = BufferedReader(InputStreamReader(sock.getInputStream(), Charsets.UTF_8))
            val writer = sock.getOutputStream().bufferedWriter()
            outWriter = writer
            fun send(obj: JSONObject) { synchronized(writer) { writer.write(obj.toString()); writer.newLine(); writer.flush() } }
            while (running) {
                val line = reader.readLine() ?: break
                if (line.isBlank()) continue
                val msg = try { JSONObject(line) } catch (_: Exception) { continue }
                val type = msg.optString("type")
                if (!authed) {
                    if (type == "AUTH" && prefsToken.isNotEmpty() && msg.optString("token") == prefsToken) {
                        authed = true
                        client = sock
                        LinkState.connected.value = true
                        LinkState.transport.value = if (sock.inetAddress?.isLoopbackAddress == true) "usb" else "wifi"
                        LinkState.status.value = "Connected (${LinkState.transport.value}) — laptop screen sharing on"
                        send(JSONObject().put("type", "AUTH_OK").put("device", android.os.Build.MODEL))
                    } else {
                        send(JSONObject().put("type", "AUTH_FAIL"))
                        break
                    }
                    continue
                }
                handleIncoming(msg, type) { send(it) }
            }
        } catch (_: Exception) {
            // client went away
        } finally {
            if (outWriter != null) outWriter = null
            if (authed && client === sock) {
                client = null
                LinkState.connected.value = false
                if (!LinkState.relayOn.value) LinkState.transport.value = "none"
                LinkState.status.value = "Laptop disconnected — still listening"
            }
            try { sock.close() } catch (_: Exception) {}
        }
    }

    private fun handleIncoming(msg: JSONObject, type: String, send: (JSONObject) -> Unit) {
        when (type) {
            "FRAME" -> decodeFrame(msg.optString("png"))
            "PING" -> send(JSONObject().put("type", "PONG").put("status", LinkState.status.value))
            "REQUEST_KEYFRAME" -> requestKeyframe()
            "CLIPBOARD_SET" -> {
                // Laptop -> phone clipboard (user-initiated from the desktop app).
                val text = msg.optString("text").take(100_000)
                if (text.isNotEmpty()) {
                    val cm = getSystemService(android.content.ClipboardManager::class.java)
                    cm?.setPrimaryClip(android.content.ClipData.newPlainText("DroidLink", text))
                }
            }
            else -> Unit
        }
    }

    private fun sendLine(obj: JSONObject) {
        val w = outWriter
        if (w != null) {
            try { synchronized(w) { w.write(obj.toString()); w.newLine(); w.flush() } } catch (_: Exception) {}
        }
    }

    /** Native phone-screen capture (Phase 3): MediaProjection consent has
     *  already been granted by the user in the system dialog. Encodes H.264
     *  (Annex-B) and streams base64 frames to the laptop over the link. */
    @Volatile private var adbWasOn: Boolean? = null

    /** Many tutoring/exam apps refuse to open while USB debugging is on.
     *  If the user granted WRITE_SECURE_SETTINGS once over ADB (desktop does
     *  this automatically on first USB link), native sharing can switch
     *  ADB_ENABLED off for the session and restore it afterwards. Native
     *  sharing needs no adbd, so the link keeps working. */
    private fun setAdbEnabled(on: Boolean) {
        try {
            android.provider.Settings.Global.putInt(contentResolver, android.provider.Settings.Global.ADB_ENABLED, if (on) 1 else 0)
        } catch (_: Exception) { /* permission not granted yet — user toggles manually */ }
    }

    fun startCapture(resultCode: Int, data: Intent) {
        if (captureRunning) return
        try {
            val wasOn = android.provider.Settings.Global.getInt(contentResolver, android.provider.Settings.Global.ADB_ENABLED, 0) == 1
            if (wasOn) { adbWasOn = true; setAdbEnabled(false) }
        } catch (_: Exception) {}
        // Android 14+ SecurityException unless a mediaProjection-type FGS is
        // already running in this app process — start ScreenCaptureService
        // (declared type mediaProjection, shows its own notification) first.
        scope.launch {
            try { startForegroundService(Intent(this@ConnectionService, ScreenCaptureService::class.java)) } catch (_: Exception) {}
            kotlinx.coroutines.delay(450)
            startCaptureInternal(resultCode, data)
        }
    }

    private fun startCaptureInternal(resultCode: Int, data: Intent) {
        if (captureRunning) return
        val mpm = getSystemService(MediaProjectionManager::class.java) ?: return
        val proj = try { mpm.getMediaProjection(resultCode, data) } catch (e: Exception) {
            android.util.Log.e("DroidLinkCap", "getMediaProjection failed", e)
            LinkState.status.value = "Capture consent rejected: ${e.message}"
            return
        } ?: return
        proj.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() { if (captureRunning) stopCapture() }
        }, null)
        val metrics = resources.displayMetrics
        val srcW = metrics.widthPixels; val srcH = metrics.heightPixels
        val scale = if (srcW > 720) 720f / srcW else 1f
        val w = ((srcW * scale).toInt() / 2 * 2).coerceAtLeast(16)
        val h = ((srcH * scale).toInt() / 2 * 2).coerceAtLeast(16)
        try {
            val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
            val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, 2_000_000)
                setInteger(MediaFormat.KEY_FRAME_RATE, 30)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
                setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline)
                setInteger(MediaFormat.KEY_LEVEL, MediaCodecInfo.CodecProfileLevel.AVCLevel31)
            }
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            val surface = codec.createInputSurface()
            codec.start()
            val vd = proj.createVirtualDisplay("droidlink-capture", w, h, metrics.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, surface, null, null)
            projection = proj; this.codec = codec; virtualDisplay = vd
            captureRunning = true
            LinkState.capturing.value = true
            scope.launch { captureLoop(codec) }
        } catch (e: Exception) {
            android.util.Log.e("DroidLinkCap", "start failed", e)
            LinkState.status.value = "Capture start failed: ${e.message}"
            try { proj.stop() } catch (_: Exception) {}
        }
    }

    private fun requestKeyframe() {
        try {
            // flush() forces a fresh CODEC_CONFIG + IDR on the next frame —
            // reliable even when the screen is static (setParameters sync-frame
            // requests are ignored by some OEM encoders).
            codec?.flush()
            android.util.Log.d("DroidLinkCap", "flush requested for keyframe")
        } catch (e: Exception) {
            android.util.Log.e("DroidLinkCap", "flush failed", e)
        }
    }

    private fun captureLoop(cdc: MediaCodec) {
        val info = MediaCodec.BufferInfo()
        while (captureRunning) {
            try {
                val idx = cdc.dequeueOutputBuffer(info, 10_000)
                if (idx >= 0) {
                    val buf = cdc.getOutputBuffer(idx)
                    if (buf != null && info.size > 0) {
                        buf.position(info.offset); buf.limit(info.offset + info.size)
                        val bytes = ByteArray(info.size); buf.get(bytes)
                        // SPS/PPS arrive in a CODEC_CONFIG buffer, not on keyframes:
                        // cache it and prepend to every keyframe so a laptop
                        // decoder subscribing late can always configure.
                        val isConfig = (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
                        val isKey = (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0
                        if (isConfig) configBytes = bytes
                        val key = isConfig || isKey
                        val payload = if (isKey && !isConfig && configBytes != null) configBytes!! + bytes else bytes
                        sendLine(JSONObject().put("type", "FRAME_H264")
                            .put("data", android.util.Base64.encodeToString(payload, android.util.Base64.NO_WRAP))
                            .put("key", key))
                        frameCounter++
                        if (frameCounter % 30 == 0) android.util.Log.d("DroidLinkCap", "frames sent=$frameCounter")
                    }
                    cdc.releaseOutputBuffer(idx, false)
                }
            } catch (_: Exception) {
                if (captureRunning) continue else break
            }
        }
    }

    fun stopCapture() {
        captureRunning = false
        if (adbWasOn == true) { setAdbEnabled(true); adbWasOn = null }
        try { stopService(Intent(this, ScreenCaptureService::class.java)) } catch (_: Exception) {}
        LinkState.capturing.value = false
        try { virtualDisplay?.release() } catch (_: Exception) {}
        try { codec?.stop(); codec?.release() } catch (_: Exception) {}
        try { projection?.stop() } catch (_: Exception) {}
        virtualDisplay = null; codec = null; projection = null
    }

    private fun decodeFrame(b64: String) {
        if (b64.isBlank()) return
        try {
            val bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return
            LinkState.latestFrame.value = bmp
        } catch (_: Exception) { /* undecodable frame — next one will arrive */ }
    }

    // ---- Internet relay via backend signaling ----
    @Volatile private var lastRelayUrl: String = ""

    private fun connectRelay(serverUrl: String) {
        if (relayWs != null) return
        lastRelayUrl = serverUrl
        val relayToken = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_RELAY_TOKEN, null)?.takeIf { it.isNotBlank() } ?: prefsToken
        val base = serverUrl.trim().trimEnd('/')
        val wsUrl = base.replaceFirst("http://", "ws://").replaceFirst("https://", "wss://") +
            "/ws/signaling?token=${java.net.URLEncoder.encode(relayToken, "UTF-8")}&deviceId=phone"
        val http = OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(0, TimeUnit.MILLISECONDS).build()
        val req = Request.Builder().url(wsUrl).build()
        relayWs = http.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                LinkState.relayOn.value = true
                LinkState.connected.value = true
                LinkState.transport.value = "internet"
                LinkState.status.value = "Connected via internet relay"
            }
            override fun onMessage(ws: WebSocket, text: String) {
                try {
                    val env = JSONObject(text)
                    val payload = env.optJSONObject("payload") ?: JSONObject()
                    if (payload.optString("kind") == "frame") decodeFrame(payload.optString("png"))
                    if (payload.optString("type") == "CLIPBOARD_SET") handleIncoming(payload, "CLIPBOARD_SET") {}
                } catch (_: Exception) {}
            }
            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                LinkState.relayOn.value = false
                relayWs = null
                if (running) {
                    LinkState.status.value = "Relay reconnecting… (${t.message})"
                    scope.launch {
                        kotlinx.coroutines.delay(3000)
                        if (running && relayWs == null && lastRelayUrl.isNotBlank()) connectRelay(lastRelayUrl)
                    }
                }
            }
            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                LinkState.relayOn.value = false
                relayWs = null
            }
        })
    }

    /** Sends a control input to the laptop over whichever transport is live. */
    fun sendInput(obj: JSONObject) {
        scope.launch {
            val c = client
            if (c != null && !c.isClosed) {
                try {
                    c.getOutputStream().bufferedWriter().use { it.write(obj.toString()); it.newLine(); it.flush() }
                    LinkState.lastInput.value = obj.optString("type")
                    return@launch
                } catch (_: Exception) { client = null }
            }
            val ws = relayWs
            if (ws != null) {
                val env = JSONObject()
                    .put("version", 1)
                    .put("type", obj.optString("type", "INPUT_TOUCH"))
                    .put("requestId", "phone-${System.currentTimeMillis()}")
                    .put("deviceId", "laptop")
                    .put("payload", obj)
                ws.send(env.toString())
                LinkState.lastInput.value = obj.optString("type")
            }
        }
    }

    companion object {
        const val PORT = 27184
        const val NOTIF_ID = 1003
        const val PREFS = "droidlink_link"
        const val KEY_TOKEN = "pairing_token"
        const val KEY_SERVER_URL = "server_url"
        const val KEY_RELAY_TOKEN = "relay_token"
        const val KEY_TRUSTED = "trusted_laptop"
        const val EXTRA_RELAY_URL = "relay_url"

        @Volatile var instance: ConnectionService? = null

        fun start(ctx: Context, relayUrl: String? = null) {
            val intent = Intent(ctx, ConnectionService::class.java)
            if (!relayUrl.isNullOrBlank()) intent.putExtra(EXTRA_RELAY_URL, relayUrl)
            androidx.core.content.ContextCompat.startForegroundService(ctx, intent)
        }
        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, ConnectionService::class.java))
        }
        fun sendInputFromUi(ctx: Context, obj: JSONObject) {
            val svc = instance
            if (svc != null) { svc.sendInput(obj); return }
            // Service not running in this process view — start it, input will flush on connect.
            start(ctx)
            LinkState.lastInput.value = obj.optString("type")
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
    }
    override fun onUnbind(intent: Intent?): Boolean {
        if (instance === this) instance = null
        return super.onUnbind(intent)
    }
}
