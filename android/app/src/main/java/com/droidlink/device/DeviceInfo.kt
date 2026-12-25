package com.droidlink.device

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.StatFs
import java.io.File

/** Real device facts read from the platform — no fabricated values. */
data class DeviceSnapshot(
    val model: String,
    val manufacturer: String,
    val androidVersion: String,
    val apiLevel: Int,
    val batteryPercent: Int?,
    val charging: Boolean?,
    val storageFreeBytes: Long,
    val storageTotalBytes: Long,
    val screenWidth: Int,
    val screenHeight: Int,
)

object DeviceInfo {
    fun snapshot(context: Context): DeviceSnapshot {
        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val status = batteryIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val percent = if (level >= 0 && scale > 0) (level * 100 / scale) else null

        val stat = StatFs(File(context.filesDir.path).path)
        val metrics = context.resources.displayMetrics

        return DeviceSnapshot(
            model = listOfNotNull(Build.MANUFACTURER, Build.MODEL).distinct().joinToString(" "),
            manufacturer = Build.MANUFACTURER ?: "",
            androidVersion = Build.VERSION.RELEASE ?: "",
            apiLevel = Build.VERSION.SDK_INT,
            batteryPercent = percent,
            charging = when (status) {
                BatteryManager.BATTERY_STATUS_CHARGING,
                BatteryManager.BATTERY_STATUS_FULL -> true
                BatteryManager.BATTERY_STATUS_DISCHARGING,
                BatteryManager.BATTERY_STATUS_NOT_CHARGING -> false
                else -> null
            },
            storageFreeBytes = stat.availableBytes,
            storageTotalBytes = stat.totalBytes,
            screenWidth = metrics.widthPixels,
            screenHeight = metrics.heightPixels,
        )
    }

    fun isCharging(context: Context): Boolean? = snapshot(context).charging
}
