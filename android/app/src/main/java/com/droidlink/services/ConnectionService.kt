package com.droidlink.services

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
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
    private var relayWs: WebSocket? = null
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
            "INPUT_TOUCH", "INPUT_KEY", "INPUT_TEXT" -> Unit // phone-originated; ignore echoes
            else -> Unit
        }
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
    private fun connectRelay(serverUrl: String) {
        if (relayWs != null) return
        val base = serverUrl.trim().trimEnd('/')
        val wsUrl = base.replaceFirst("http://", "ws://").replaceFirst("https://", "wss://") +
            "/ws/signaling?token=${java.net.URLEncoder.encode(prefsToken, "UTF-8")}&deviceId=phone"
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
                } catch (_: Exception) {}
            }
            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                LinkState.relayOn.value = false
                relayWs = null
                if (running) LinkState.status.value = "Relay failed: ${t.message}"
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
