package com.droidlink

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.droidlink.services.ConnectionService
import com.droidlink.services.LinkState
import com.droidlink.ui.theme.DroidLinkTheme
import org.json.JSONObject
import java.security.SecureRandom

private enum class Tab(val label: String) { LAPTOP("Laptop"), CONNECT("Connect"), SCREEN("Screen"), SETTINGS("Settings") }

class MainActivity : ComponentActivity() {
    private val notifLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}
    private val projectionLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val data = result.data
        if (result.resultCode == android.app.Activity.RESULT_OK && data != null) {
            ConnectionService.instance?.startCapture(result.resultCode, data)
                ?: ConnectionService.start(this).also {
                    android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(
                        { ConnectionService.instance?.startCapture(result.resultCode, data) }, 600)
                }
        }
    }
    private fun requestPhoneCapture() {
        val mpm = getSystemService(android.media.projection.MediaProjectionManager::class.java)
        projectionLauncher.launch(mpm.createScreenCaptureIntent())
    }

    private fun ensureToken(): String {
        val prefs = getSharedPreferences(ConnectionService.PREFS, MODE_PRIVATE)
        prefs.getString(ConnectionService.KEY_TOKEN, null)?.let { return it }
        val bytes = ByteArray(16); SecureRandom().nextBytes(bytes)
        val token = bytes.joinToString("") { "%02x".format(it) }
        prefs.edit().putString(ConnectionService.KEY_TOKEN, token).apply()
        return token
    }

    private fun requestNotif() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ensureToken()
        setContent {
            DroidLinkTheme {
                DroidLinkApp(
                    onStartListening = { url -> requestNotif(); ConnectionService.start(this, url) },
                    onStopListening = { ConnectionService.stop(this) },
                    onSharePhoneScreen = { requestPhoneCapture() },
                    onStopPhoneScreen = { ConnectionService.instance?.stopCapture() },
                )
            }
        }
    }
}

private fun phoneIp(ctx: Context): String {
    return try {
        @Suppress("DEPRECATION")
        val ip = (ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).connectionInfo.ipAddress
        if (ip != 0) (0..3).joinToString(".") { i -> ((ip shr (i * 8)) and 0xFF).toString() } else "—"
    } catch (_: Exception) { "—" }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DroidLinkApp(
    onStartListening: (String?) -> Unit, onStopListening: () -> Unit,
    onSharePhoneScreen: () -> Unit, onStopPhoneScreen: () -> Unit,
) {
    var tab by remember { mutableStateOf(Tab.LAPTOP) }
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
                                    Tab.LAPTOP -> Icons.Filled.Home
                                    Tab.CONNECT -> Icons.Filled.Cable
                                    Tab.SCREEN -> Icons.Filled.DesktopWindows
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
                Tab.LAPTOP -> LaptopTab(onGoConnect = { tab = Tab.CONNECT }, onGoScreen = { tab = Tab.SCREEN }, onSharePhoneScreen = onSharePhoneScreen, onStopPhoneScreen = onStopPhoneScreen)
                Tab.CONNECT -> ConnectTab(onStartListening = onStartListening, onStopListening = onStopListening)
                Tab.SCREEN -> LaptopScreenTab()
                Tab.SETTINGS -> SettingsTab(onStopListening = onStopListening)
            }
        }
    }
}

@Composable
private fun StatusCard() {
    val status by LinkState.status.collectAsStateWithLifecycle()
    val connected by LinkState.connected.collectAsStateWithLifecycle()
    val transport by LinkState.transport.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val trusted = remember { ctx.getSharedPreferences(ConnectionService.PREFS, Context.MODE_PRIVATE).getString(ConnectionService.KEY_TRUSTED, null) }
    Card {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(trusted?.let { "Your laptop: $it" } ?: "No laptop trusted yet — pair once in Connect.", style = MaterialTheme.typography.titleMedium)
            Text("Status: $status")
            Text("Transport: $transport · Connected: ${if (connected) "yes" else "no"}")
        }
    }
}

@Composable
private fun LaptopTab(onGoConnect: () -> Unit, onGoScreen: () -> Unit, onSharePhoneScreen: () -> Unit, onStopPhoneScreen: () -> Unit) {
    val capturing by LinkState.capturing.collectAsStateWithLifecycle()
    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Your laptop, from your phone", style = MaterialTheme.typography.headlineSmall)
        Text(
            "DroidLink pairs this phone with your laptop once (one token). After that, connect over USB, Wi-Fi, USB tethering, Bluetooth PAN or the internet — and view/control the laptop screen right here, with the same theme and settings as the Windows app.",
            style = MaterialTheme.typography.bodyMedium,
        )
        StatusCard()
        Button(onClick = onGoConnect) { Icon(Icons.Filled.Cable, null); Spacer(Modifier.width(8.dp)); Text("Connect to laptop") }
        OutlinedButton(onClick = onGoScreen) { Icon(Icons.Filled.DesktopWindows, null); Spacer(Modifier.width(8.dp)); Text("Open laptop screen") }
        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Share this phone's screen (native smooth video)", style = MaterialTheme.typography.titleSmall)
                Text(if (capturing) "Capturing now — the laptop's Mirror & Control page shows smooth native video." else "Android asks for screen-capture consent each session. Video goes only to your paired laptop over the link.", style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = onSharePhoneScreen, enabled = !capturing) { Text("Share phone screen") }
                    OutlinedButton(onClick = onStopPhoneScreen, enabled = capturing) { Text("Stop") }
                }
            }
        }
        Text("Secure by design: connections need your pairing token, accepted laptops are explicit, and nothing connects silently. Screen sharing of this phone to the laptop still runs through the Windows app (USB/Wi-Fi).", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun ConnectTab(onStartListening: (String?) -> Unit, onStopListening: () -> Unit) {
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences(ConnectionService.PREFS, Context.MODE_PRIVATE) }
    var token by remember { mutableStateOf(prefs.getString(ConnectionService.KEY_TOKEN, "") ?: "") }
    var laptopName by remember { mutableStateOf(prefs.getString(ConnectionService.KEY_TRUSTED, "") ?: "") }
    var serverUrl by remember { mutableStateOf(prefs.getString(ConnectionService.KEY_SERVER_URL, "") ?: "") }
    var relayToken by remember { mutableStateOf(prefs.getString(ConnectionService.KEY_RELAY_TOKEN, "") ?: "") }
    val ip = remember { phoneIp(ctx) }

    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Connect — pair once, use any way", style = MaterialTheme.typography.headlineSmall)

        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Pairing token (same forever until you revoke it)", style = MaterialTheme.typography.titleSmall)
                Text(token, style = MaterialTheme.typography.bodyLarge)
                Text("Enter this exact token once on the laptop (Connection Manager → Phone App Link). Every transport below uses it.", style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(laptopName, { laptopName = it }, label = { Text("Laptop name (e.g. My Laptop)") }, singleLine = true)
                Button(onClick = {
                    prefs.edit().putString(ConnectionService.KEY_TRUSTED, laptopName.ifBlank { "Windows PC" }).apply()
                }) { Text("Trust this laptop") }
            }
        }

        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("1 · USB cable", style = MaterialTheme.typography.titleSmall)
                Text("Keep USB debugging on. On the laptop press “Connect by USB” — DroidLink forwards a secure local port to this phone. No network needed.", style = MaterialTheme.typography.bodySmall)
            }
        }
        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("2 · Wi-Fi / USB tethering / Bluetooth PAN", style = MaterialTheme.typography.titleSmall)
                Text("This phone's IP on the current network: $ip (port ${ConnectionService.PORT}). Enter it on the laptop. Works over Wi-Fi, USB-tether (rndis) and Bluetooth-PAN (bnep) networks alike — pairing is the same.", style = MaterialTheme.typography.bodySmall)
            }
        }
        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("3 · Internet (any network)", style = MaterialTheme.typography.titleSmall)
                Text("Relay through your DroidLink backend (the laptop must run it, or your deployed server). Encrypted WebSocket, token-authed.", style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(serverUrl, { serverUrl = it }, label = { Text("Backend URL e.g. http://1.2.3.4:8787") }, singleLine = true)
                OutlinedTextField(relayToken, { relayToken = it }, label = { Text("Relay token (same as laptop entered)") }, singleLine = true)
                Text("Works on mobile data / any network once the backend is reachable. The laptop registers this token once (Connection Manager → Mobile/Internet), then both sides auto-reconnect.", style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = {
                        prefs.edit().putString(ConnectionService.KEY_SERVER_URL, serverUrl)
                            .putString(ConnectionService.KEY_RELAY_TOKEN, relayToken).apply()
                        onStartListening(serverUrl.ifBlank { null })
                    }) { Text("Start + connect relay") }
                    OutlinedButton(onClick = onStopListening) { Text("Stop") }
                }
            }
        }

        Button(onClick = { onStartListening(null) }, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Filled.PlayArrow, null); Spacer(Modifier.width(8.dp)); Text("Start listening (USB / Wi-Fi / tether / BT)")
        }
        StatusCard()
    }
}

@Composable
private fun LaptopScreenTab() {
    val ctx = LocalContext.current
    val frame by LinkState.latestFrame.collectAsStateWithLifecycle()
    val lastInput by LinkState.lastInput.collectAsStateWithLifecycle()
    var text by remember { mutableStateOf("") }
    var dragStart by remember { mutableStateOf<Pair<Float, Float>?>(null) }
    var dragEnd by remember { mutableStateOf<Pair<Float, Float>?>(null) }

    fun send(obj: JSONObject) = ConnectionService.sendInputFromUi(ctx, obj)

    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Laptop screen", style = MaterialTheme.typography.headlineSmall)
        Text("Tap = mouse click on the laptop. Drag = swipe/drag. Buttons send real keys to the laptop.", style = MaterialTheme.typography.bodySmall)
        val bmp = frame
        Box(
            Modifier.fillMaxWidth()
                .then(if (bmp != null) Modifier.aspectRatio(bmp.width.toFloat() / bmp.height.toFloat()) else Modifier.aspectRatio(16f / 9f))
                .background(MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            if (bmp != null) {
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = "Laptop screen",
                    contentScale = androidx.compose.ui.layout.ContentScale.FillBounds,
                    modifier = Modifier.fillMaxSize()
                        .pointerInput(bmp) {
                            detectTapGestures { offset ->
                                send(JSONObject().put("type", "INPUT_TOUCH").put("action", "tap")
                                    .put("x", offset.x / size.width).put("y", offset.y / size.height))
                            }
                        }
                        .pointerInput(bmp) {
                            detectDragGestures(
                                onDragStart = { dragStart = it.x to it.y; dragEnd = it.x to it.y },
                                onDragEnd = {
                                    val s = dragStart; val e = dragEnd
                                    if (s != null && e != null) send(JSONObject().put("type", "INPUT_TOUCH").put("action", "swipe")
                                        .put("fromX", s.first / size.width).put("fromY", s.second / size.height)
                                        .put("toX", e.first / size.width).put("toY", e.second / size.height).put("durationMs", 350))
                                    dragStart = null; dragEnd = null
                                },
                                onDrag = { change, _ -> dragEnd = change.position.x to change.position.y; change.consume() },
                            )
                        },
                )
            } else {
                Text("No laptop screen yet — connect in the Connect tab, then on the laptop press “Share laptop screen to phone”.", style = MaterialTheme.typography.bodyMedium)
            }
        }
        if (lastInput.isNotBlank()) Text("Last input sent: $lastInput", style = MaterialTheme.typography.bodySmall)

        val keys = listOf(
            "ENTER" to "Enter", "ESCAPE" to "Esc", "TAB" to "Tab", "BACKSPACE" to "Bksp",
            "DELETE" to "Del", "HOME" to "Home", "META" to "Win", "VOLUME_UP" to "Vol +",
            "ARROW_UP" to "↑", "ARROW_DOWN" to "↓", "ARROW_LEFT" to "←", "ARROW_RIGHT" to "→",
            "VOLUME_DOWN" to "Vol −",
        )
        Text("Keys", style = MaterialTheme.typography.titleSmall)
        keys.chunked(4).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                row.forEach { (k, label) ->
                    OutlinedButton(
                        onClick = { send(JSONObject().put("type", "INPUT_KEY").put("key", k)) },
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 6.dp),
                    ) { Text(label, maxLines = 1) }
                }
                repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
        OutlinedTextField(text, { text = it }, label = { Text("Type on laptop") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Button(onClick = {
            if (text.isNotBlank()) send(JSONObject().put("type", "INPUT_TEXT").put("text", text))
        }) { Text("Send text to laptop") }
        OutlinedButton(onClick = {
            try {
                val cm = ctx.getSystemService(android.content.ClipboardManager::class.java)
                val clip = cm?.primaryClip
                val t = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(ctx)?.toString() ?: "" else ""
                if (t.isNotBlank()) send(JSONObject().put("type", "CLIPBOARD_SET").put("text", t.take(100_000)).put("origin", "phone"))
                else text = ""
                if (t.isBlank()) text = "Clipboard is empty or Android blocked background read — copy something, keep DroidLink open, retry."
            } catch (e: Exception) { text = "Clip: ${e.message}" }
        }, modifier = Modifier.fillMaxWidth()) { Text("Copy phone clipboard → laptop") }
    }
}

@Composable
private fun SettingsTab(onStopListening: () -> Unit) {
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences(ConnectionService.PREFS, Context.MODE_PRIVATE) }
    var quality by remember { mutableStateOf(prefs.getString("frame_quality", "Balanced") ?: "Balanced") }
    var serverUrl by remember { mutableStateOf(prefs.getString(ConnectionService.KEY_SERVER_URL, "") ?: "") }
    var trusted by remember { mutableStateOf(prefs.getString(ConnectionService.KEY_TRUSTED, "") ?: "") }

    Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Settings", style = MaterialTheme.typography.headlineSmall)
        Text("Same settings language as the Windows app. Theme: DroidLink Dark (shared palette).", style = MaterialTheme.typography.bodySmall)
        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Laptop screen quality", style = MaterialTheme.typography.titleSmall)
                listOf("Low", "Balanced", "High").forEach { q ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = quality == q, onClick = {
                            quality = q; prefs.edit().putString("frame_quality", q).apply()
                        })
                        Text(q)
                    }
                }
                OutlinedTextField(serverUrl, { serverUrl = it }, label = { Text("Relay server URL") }, singleLine = true)
                OutlinedTextField(trusted, { trusted = it }, label = { Text("Trusted laptop name") }, singleLine = true)
                Button(onClick = {
                    prefs.edit().putString(ConnectionService.KEY_SERVER_URL, serverUrl)
                        .putString(ConnectionService.KEY_TRUSTED, trusted).apply()
                }) { Text("Save") }
            }
        }
        Card {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Pairing security", style = MaterialTheme.typography.titleSmall)
                Text("Revoke pairing: generates a new token, disconnects the laptop immediately, and requires re-pairing on the laptop.", style = MaterialTheme.typography.bodySmall)
                OutlinedButton(onClick = {
                    val bytes = ByteArray(16); SecureRandom().nextBytes(bytes)
                    val token = bytes.joinToString("") { "%02x".format(it) }
                    onStopListening()
                    prefs.edit().putString(ConnectionService.KEY_TOKEN, token).apply()
                }) { Text("Revoke pairing & regenerate token") }
            }
        }
        Text("DroidLink 0.1.0 — no silent connections, no hidden capture. Secure/DRM phone screens may stay black on the laptop mirror (Android OS rule); every permitted screen is mirrorable.", style = MaterialTheme.typography.bodySmall)
    }
}
