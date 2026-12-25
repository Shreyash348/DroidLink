package com.droidlink.services

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.view.accessibility.AccessibilityEvent

/** Accessibility input provider (Phase 4, provider #2).
 *
 *  Honest scope: dispatchGesture can tap/swipe on most apps when the user
 *  has explicitly enabled this service. It CANNOT click system UI reliably,
 *  bypass lockscreens, or read secure windows — and this service is
 *  configured with canRetrieveWindowContent=false, so it reads nothing.
 *  The ADB provider (desktop-side) is preferred for USB sessions. */
class DroidLinkAccessibilityService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Intentionally passive in Phase 1: no content read, no dispatch
        // without an explicitly authorised remote-control session flag.
    }

    override fun onInterrupt() { /* system interrupt — nothing to do */ }

    /** Tap at absolute pixel coordinates. Returns false if the service is
     *  not enabled — callers must fall back/report, never claim success. */
    fun tap(xPx: Float, yPx: Float): Boolean {
        val path = Path().apply { moveTo(xPx, yPx) }
        val gesture = GestureDescription.StrokeDescription(path, 0, 100)
        return dispatchGesture(GestureDescription.Builder().addStroke(gesture).build(), null, null)
    }

    fun swipe(fromX: Float, fromY: Float, toX: Float, toY: Float, durationMs: Long): Boolean {
        val path = Path().apply { moveTo(fromX, fromY); lineTo(toX, toY) }
        val gesture = GestureDescription.StrokeDescription(path, 0, durationMs.coerceIn(50, 5000))
        return dispatchGesture(GestureDescription.Builder().addStroke(gesture).build(), null, null)
    }

    companion object {
        @Volatile var instance: DroidLinkAccessibilityService? = null
    }

    override fun onServiceConnected() { instance = this }
    override fun onUnbind(intent: android.content.Intent?): Boolean {
        if (instance === this) instance = null
        return super.onUnbind(intent)
    }
}
