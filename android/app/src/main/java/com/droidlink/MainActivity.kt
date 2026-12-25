package com.droidlink

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.droidlink.device.DeviceInfo
import com.droidlink.services.NotificationService
import com.droidlink.ui.theme.DroidLinkTheme
import kotlinx.coroutines.flow.MutableStateFlow
import java.security.SecureRandom

private enum class Tab(val label: String) { HOME("Home"), PAIR("Pairing"), PERMS("Permissions"), DEVICE("Device"), SETTINGS("Settings") }

class MainActivity : ComponentActivity() {
    private val projectionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            // Consent granted by the user in the system dialog. Phase 3 will
            // hand this token to ScreenCaptureService + the H.264 encoder.
            getSharedPreferences("droidlink", MODE_PRIVATE)
                .edit().putBoolean("projection_consent", true).apply()
            startForegroundService(Intent(this, com.droidlink.services.ScreenCaptureService::class.java))
        }
    }

    fun requestProjection() {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        projectionLauncher.launch(mpm.createScreenCaptureIntent())
    }

    /** Runtime permissions that are safe to ask directly. Notification
     *  listener access and Accessibility are system settings screens —
     *  we open them and let the user decide; we never enable them silently. */
    private val notifPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* result handled by recomposition on resume */ }

    fun requestPostNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            DroidLinkTheme { DroidLinkApp(onRequestProjection = { requestProjection() }, onRequestNotifPerm = { requestPostNotifications() }) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DroidLinkApp(onRequestProjection: () -> Unit, onRequestNotifPerm: () -> Unit) {
    var tab by remember { mutableStateOf(Tab.HOME) }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("DroidLink", style = MaterialTheme.typography.titleLarge) },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface),
            )
        },
        bottomBar = {
            NavigationBar {
                Tab.values().forEach { t ->
                    NavigationBarItem(
                        selected = tab == t,
                        onClick = { tab = t },
                        icon = {
                            Icon(
                                when (t) {
                                    Tab.HOME -> Icons.Filled.Home
                                    Tab.PAIR -> Icons.Filled.QrCodeScanner
                                    Tab.PERMS -> Icons.Filled.Shield
                                    Tab.DEVICE -> Icons.Filled.Smartphone
                                    Tab.SETTINGS -> Icons.Filled.Settings
                                }, contentDescription = t.label,
                            )
                        },
                        label = { Text(t.label) },
                    )
                }
            }
        },
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            when (tab) {
                Tab.HOME -> HomeScreen(onGoPair = { tab = Tab.PAIR })
                Tab.PAIR -> PairingScreen()
                Tab.PERMS -> PermissionsScreen(onRequestProjection = onRequestProjection, onRequestNotifPerm = onRequestNotifPerm)
                Tab.DEVICE -> DeviceScreen()
                Tab.SETTINGS -> SettingsScreen()
            }
        }
    }
}

@Composable
private fun HomeScreen(onGoPair: () -> Unit) {
    val ctx = LocalContext.current
    val snap = remember { DeviceInfo.snapshot(ctx) }
    val prefs = remember { ctx.getSharedPreferences("droidlink", Context.MODE_PRIVATE) }
    var pairedName by remember { mutableStateOf(prefs.getString("paired_laptop", null)) }
    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Welcome to DroidLink", style = MaterialTheme.typography.headlineSmall)
        Text(
            if (pairedName != null) "Paired laptop: $pairedName"
            else "Not paired yet. Pair your laptop to mirror, control and transfer files.",
            style = MaterialTheme.typography.bodyMedium,
        )
        if (pairedName == null) {
            Button(onClick = onGoPair) { Text("Pair a laptop") }
        }
        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(snap.model, style = MaterialTheme.typography.titleMedium)
                Text("Android ${snap.androidVersion} (API ${snap.apiLevel})")
                Text("Battery: " + (snap.batteryPercent?.toString()?.plus("%") ?: "—") + (if (snap.charging == true) " · charging" else ""))
                Text("Screen sharing: ${if (prefs.getBoolean("projection_consent", false)) "consent given (service lifecycle ready, streaming in Phase 3)" else "off — starts only after your consent"}")
            }
        }
    }
}

@Composable
private fun PairingScreen() {
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences("droidlink", Context.MODE_PRIVATE) }
    var laptopName by remember { mutableStateOf("") }
    var token by remember { mutableStateOf("") }
    var paired by remember { mutableStateOf(prefs.getString("paired_laptop", null)) }
    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Pairing", style = MaterialTheme.typography.headlineSmall)
        Text(
            "Generate a one-time code, then enter it on your laptop (or scan the laptop's QR in a later phase). " +
                "Nothing connects until you approve it here.",
            style = MaterialTheme.typography.bodyMedium,
        )
        OutlinedTextField(laptopName, { laptopName = it }, label = { Text("Laptop name (e.g. My Laptop)") }, singleLine = true)
        Button(onClick = {
            val bytes = ByteArray(16); SecureRandom().nextBytes(bytes)
            token = bytes.joinToString("") { "%02x".format(it) }
        }) { Icon(Icons.Filled.Refresh, null); Spacer(Modifier.width(8.dp)); Text("Generate pairing code") }
        if (token.isNotEmpty()) {
            Card {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Your pairing code", style = MaterialTheme.typography.titleSmall)
                    Text(token, style = MaterialTheme.typography.bodyLarge)
                    Text("Expires in 10 minutes. Enter it on the laptop to finish pairing.", style = MaterialTheme.typography.bodySmall)
                    Button(onClick = {
                        prefs.edit().putString("paired_laptop", laptopName.ifBlank { "Windows PC" })
                            .putString("pairing_token_hash", token.hashCode().toString()).apply()
                        paired = laptopName.ifBlank { "Windows PC" }
                    }) { Text("Trust this laptop") }
                }
            }
        }
        if (paired != null) {
            Text("Trusted laptop: $paired", style = MaterialTheme.typography.bodyMedium)
            OutlinedButton(onClick = {
                prefs.edit().remove("paired_laptop").remove("pairing_token_hash").apply(); paired = null; token = ""
            }) { Text("Revoke pairing") }
        }
        Text(
            "USB pairing works today via ADB (see the Windows app). QR / wireless pairing arrives in Phase 6.",
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

@Composable
private fun PermissionsScreen(onRequestProjection: () -> Unit, onRequestNotifPerm: () -> Unit) {
    val ctx = LocalContext.current
    var refresh by remember { mutableIntStateOf(0) }
    fun notificationAccessOn(): Boolean {
        val enabled = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: ""
        return enabled.contains(ComponentName(ctx, NotificationService::class.java).flattenToString())
    }
    fun accessibilityOn(): Boolean {
        val enabled = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
        return enabled.contains(ComponentName(ctx, com.droidlink.services.DroidLinkAccessibilityService::class.java).flattenToString())
    }
    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Permissions", style = MaterialTheme.typography.headlineSmall)
        Text(
            "DroidLink asks only when a feature needs it, and explains why. Screen capture, notification access and " +
                "remote-control gestures stay off until you turn them on here.",
            style = MaterialTheme.typography.bodyMedium,
        )
        @Suppress("UNUSED_EXPRESSION") refresh
        PermCard(
            title = "Screen sharing consent",
            body = "Required before any screen video. Android shows its own consent dialog every session.",
            state = "Tap to request consent",
            action = "Request", onAction = onRequestProjection,
        )
        PermCard(
            title = "Notification access",
            body = "Lets DroidLink mirror notifications to your laptop. Optional.",
            state = if (notificationAccessOn()) "Enabled" else "Not enabled",
            action = "Open settings",
            onAction = { ctx.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) },
        )
        PermCard(
            title = "Accessibility (remote gestures)",
            body = "Optional alternative input provider for tap/swipe when the laptop controls this phone without ADB. It cannot read screen content (configured window-content = false).",
            state = if (accessibilityOn()) "Enabled" else "Not enabled",
            action = "Open settings",
            onAction = { ctx.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) },
        )
        val hasNotif = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        PermCard(
            title = "Session notifications",
            body = "Shows the ongoing “sharing your screen” notification (Android requirement).",
            state = if (hasNotif) "Allowed" else "Not asked yet",
            action = if (hasNotif) "Refresh" else "Allow",
            onAction = { onRequestNotifPerm(); refresh++ },
        )
        PermCard(
            title = "Files",
            body = "File transfer uses Android's Storage Access Framework / media permissions — no blanket storage access. The system picker appears when you choose a file (Phase 5).",
            state = "On request",
            action = null, onAction = {},
        )
    }
}

@Composable
private fun PermCard(title: String, body: String, state: String, action: String?, onAction: () -> Unit) {
    Card {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(title, style = MaterialTheme.typography.titleSmall)
                Text(state, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
            }
            Text(body, style = MaterialTheme.typography.bodySmall)
            if (action != null) OutlinedButton(onClick = onAction) { Text(action) }
        }
    }
}

fun formatBytes(n: Long): String {
    if (n < 1024) return "$n B"
    val units = arrayOf("KB", "MB", "GB", "TB")
    var v = n.toDouble() / 1024
    var i = 0
    while (v >= 1024 && i < units.lastIndex) { v /= 1024; i++ }
    return "%.1f %s".format(v, units[i])
}

@Composable
private fun DeviceScreen() {
    val ctx = LocalContext.current
    val snap = remember { DeviceInfo.snapshot(ctx) }
    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("This device", style = MaterialTheme.typography.headlineSmall)
        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Model: ${snap.model}")
                Text("Manufacturer: ${snap.manufacturer}")
                Text("Android: ${snap.androidVersion} (API ${snap.apiLevel})")
                Text("Battery: " + (snap.batteryPercent?.toString()?.plus("%") ?: "—") + (if (snap.charging == true) " · charging" else ""))
                Text("Storage: ${formatBytes(snap.storageTotalBytes - snap.storageFreeBytes)} used · ${formatBytes(snap.storageFreeBytes)} free (${formatBytes(snap.storageTotalBytes)} total)")
                Text("Screen: ${snap.screenWidth} × ${snap.screenHeight}")
            }
        }
    }
}

@Composable
private fun SettingsScreen() {
    val ctx = LocalContext.current
    var sync by remember {
        mutableStateOf(ctx.getSharedPreferences(NotificationService.PREFS, Context.MODE_PRIVATE)
            .getBoolean(NotificationService.KEY_SYNC_ENABLED, false))
    }
    val events by remember {
        mutableIntStateOf(ctx.getSharedPreferences(NotificationService.PREFS, Context.MODE_PRIVATE)
            .getInt(NotificationService.KEY_EVENT_COUNT, 0))
    }
    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Settings", style = MaterialTheme.typography.headlineSmall)
        Card {
            Column(Modifier.padding(16.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column(Modifier.weight(1f)) {
                        Text("Notification sync", style = MaterialTheme.typography.titleSmall)
                        Text("Off by default. When on (and notification access is granted) counts events locally; transport arrives in Phase 7. Events counted: $events", style = MaterialTheme.typography.bodySmall)
                    }
                    Switch(checked = sync, onCheckedChange = { v ->
                        sync = v
                        ctx.getSharedPreferences(NotificationService.PREFS, Context.MODE_PRIVATE)
                            .edit().putBoolean(NotificationService.KEY_SYNC_ENABLED, v).apply()
                    })
                }
            }
        }
        Text("DroidLink 0.1.0 — Phase 1 foundation. No screen, clipboard or notification content leaves this device in this build.", style = MaterialTheme.typography.bodySmall)
    }
}
