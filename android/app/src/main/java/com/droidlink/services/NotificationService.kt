package com.droidlink.services

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log

/** Forwards notifications to the paired laptop ONLY when the user has
 *  granted notification access (system setting) and enabled sync in the
 *  app. Content is never collected silently. Phase 7 wires the transport;
 *  here we just count events so the permission screen can show real state. */
class NotificationService : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val prefs = getSharedPreferences(PREFS, MODE_PRIVATE)
        if (!prefs.getBoolean(KEY_SYNC_ENABLED, false)) return
        val count = prefs.getInt(KEY_EVENT_COUNT, 0) + 1
        prefs.edit().putInt(KEY_EVENT_COUNT, count).apply()
        Log.d(TAG, "notification from ${sbn.packageName} (sync on, count=$count)")
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification) { /* Phase 7 */ }

    companion object {
        private const val TAG = "DroidLinkNotif"
        const val PREFS = "droidlink_notifications"
        const val KEY_SYNC_ENABLED = "sync_enabled"
        const val KEY_EVENT_COUNT = "event_count"
    }
}
