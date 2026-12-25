package com.droidlink.services

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.projection.MediaProjection
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.droidlink.R

/** Foreground service that owns a MediaProjection capture session.
 *
 *  Phase 1 scope: lifecycle only — shows the mandatory visible notification
 *  and stops immediately on ACTION_STOP / onDestroy. The H.264 encoder +
 *  WebRTC transport attach here in Phase 3 (native streaming); until then
 *  no frames leave the device, which is the safe default.
 *  The projection token is only ever created after the user taps the
 *  system screen-capture consent dialog (see MainActivity.requestProjection). */
class ScreenCaptureService : Service() {

    private var projection: MediaProjection? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> { stopSelf(); return START_NOT_STICKY }
        }
        val channelId = ensureChannel()
        val notification: Notification = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("DroidLink is sharing your screen")
            .setContentText("Visible to you at all times. Stop anytime from here or the app.")
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        } else {
            startForeground(NOTIF_ID, notification)
        }
        return START_STICKY
    }

    fun setProjection(p: MediaProjection?) {
        projection?.stop()
        projection = p
        projection?.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                projection = null
                stopSelf()
            }
        }, null)
    }

    override fun onDestroy() {
        projection?.stop()
        projection = null
        super.onDestroy()
    }

    private fun ensureChannel(): String {
        val manager = getSystemService(NotificationManager::class.java)
        val id = "screen_share"
        if (manager.getNotificationChannel(id) == null) {
            manager.createNotificationChannel(
                NotificationChannel(id, "Screen sharing", NotificationManager.IMPORTANCE_LOW)
            )
        }
        return id
    }

    companion object {
        const val NOTIF_ID = 1001
        const val ACTION_STOP = "com.droidlink.STOP_CAPTURE"
    }
}
