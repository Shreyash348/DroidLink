package com.droidlink.services

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.droidlink.R
import java.io.ByteArrayOutputStream
import java.net.ServerSocket
import kotlin.concurrent.thread

/** On-device agent for real app labels/icons (desktop reads them over an
 *  `adb forward`ed localhost port — nothing leaves the USB/Wi-Fi link).
 *  GET /apps        -> JSON [{"pkg":"...","label":"..."}] for user apps
 *  GET /icon/<pkg>  -> 144px PNG of the app's launcher icon
 *  GET /ping        -> "ok"
 *  Started by the desktop app via `am start-foreground-service` when the
 *  Applications page loads; stoppable any time (visible notification). */
class IconService : Service() {

    @Volatile private var running = false
    private var server: ServerSocket? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(NOTIF_ID, buildNotification())
        if (!running) {
            running = true
            thread(name = "droidlink-icon-server") { serve() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        try { server?.close() } catch (_: Exception) {}
        server = null
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        val id = "icon_service"
        if (manager.getNotificationChannel(id) == null) {
            manager.createNotificationChannel(NotificationChannel(id, "App icons", NotificationManager.IMPORTANCE_LOW))
        }
        return NotificationCompat.Builder(this, id)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("DroidLink app list service")
            .setContentText("Serving app names/icons to your laptop over USB/Wi-Fi debugging only.")
            .setOngoing(true)
            .build()
    }

    private fun serve() {
        try {
            val socket = ServerSocket(PORT)
            server = socket
            while (running) {
                val client = try { socket.accept() } catch (_: Exception) { break }
                thread {
                    try {
                        val reader = client.getInputStream().bufferedReader()
                        val requestLine = reader.readLine() ?: ""
                        val path = requestLine.split(" ").getOrNull(1) ?: "/"
                        val (code, type, body) = handle(path)
                        val out = client.getOutputStream()
                        val header = "HTTP/1.1 $code\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n"
                        out.write(header.toByteArray(Charsets.UTF_8))
                        out.write(body)
                        out.flush()
                    } catch (_: Exception) {
                    } finally {
                        try { client.close() } catch (_: Exception) {}
                    }
                }
            }
        } catch (_: Exception) {
            // Port busy (already running) — nothing to do.
        }
    }

    private data class Resp(val code: String, val type: String, val body: ByteArray)

    private fun handle(path: String): Resp {
        val pm = packageManager
        return when {
            path == "/ping" -> Resp("200 OK", "text/plain", "ok".toByteArray())
            path == "/apps" -> {
                val apps = pm.getInstalledApplications(PackageManager.GET_META_DATA)
                    .filter { (it.flags and ApplicationInfo.FLAG_SYSTEM) == 0 }
                val json = apps.joinToString(",", "[", "]") { app ->
                    val label = pm.getApplicationLabel(app).toString().replace("\\", "\\\\").replace("\"", "\\\"")
                    "{\"pkg\":\"${app.packageName}\",\"label\":\"$label\"}"
                }
                Resp("200 OK", "application/json", json.toByteArray(Charsets.UTF_8))
            }
            path.startsWith("/icon/") -> {
                val pkg = path.removePrefix("/icon/").substringBefore("?")
                if (!Regex("^[A-Za-z0-9._]+$").matches(pkg)) Resp("400 Bad Request", "text/plain", ByteArray(0))
                else try {
                    val png = drawableToPng(pm.getApplicationIcon(pkg))
                    Resp("200 OK", "image/png", png)
                } catch (_: Exception) {
                    Resp("404 Not Found", "text/plain", ByteArray(0))
                }
            }
            else -> Resp("404 Not Found", "text/plain", ByteArray(0))
        }
    }

    private fun drawableToPng(drawable: Drawable, size: Int = 144): ByteArray {
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        drawable.setBounds(0, 0, size, size)
        drawable.draw(canvas)
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 90, out)
        return out.toByteArray()
    }

    companion object {
        const val PORT = 27183
        const val NOTIF_ID = 1002
    }
}
