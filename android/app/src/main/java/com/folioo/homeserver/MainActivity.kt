package com.folioo.homeserver

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val preferences = getSharedPreferences("connection", Context.MODE_PRIVATE)
        setContent {
            val colors = if (isSystemInDarkTheme()) darkColorScheme(
                primary = Color(0xfff58fb5), onPrimary = Color(0xff381326),
                primaryContainer = Color(0xff3d2230), onPrimaryContainer = Color(0xffffd2e2),
                background = Color(0xff161013), surface = Color(0xff211a1e),
                surfaceVariant = Color(0xff2a2126), onSurface = Color(0xfff3ebe6),
                onSurfaceVariant = Color(0xffb3a6aa), outlineVariant = Color(0xff3a3035),
            ) else lightColorScheme(
                primary = Color(0xffb8325f), onPrimary = Color.White,
                primaryContainer = Color(0xfffbe3ec), onPrimaryContainer = Color(0xff8c2048),
                background = Color(0xfff7f3ee), surface = Color(0xfffffdfa),
                surfaceVariant = Color(0xffefe8de), onSurface = Color(0xff2a1f24),
                onSurfaceVariant = Color(0xff6d6164), outlineVariant = Color(0xffe7dfd8),
            )
            MaterialTheme(colorScheme = colors, shapes = Shapes(
                small = RoundedCornerShape(8.dp), medium = RoundedCornerShape(12.dp),
                large = RoundedCornerShape(18.dp),
            )) {
                Surface(Modifier.fillMaxSize(), color = colors.background) {
                    HomeServer(preferences.getString("address", "") ?: "") {
                        preferences.edit().putString("address", it).apply()
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeServer(saved: String, save: (String) -> Unit) {
    var input by rememberSaveable { mutableStateOf(saved) }
    var password by remember { mutableStateOf("") }
    var api by remember { mutableStateOf<ServerApi?>(null) }
    var signedIn by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    if (signedIn) {
        Dashboard(checkNotNull(api), onExpired = {
            signedIn = false
            error = "Your session expired. Sign in again."
        }, onSignOut = {
            val old = api
            api = old?.let { ServerApi(it.address) }
            signedIn = false
            error = null
            scope.launch { runCatching { old?.logout() } }
        }, onChange = {
            api = null
            signedIn = false
            error = null
        })
        return
    }
    BackHandler(api != null && !busy) {
        api = null
        password = ""
        error = null
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding(),
        contentPadding = PaddingValues(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item {
            Column(Modifier.widthIn(max = 440.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                Spacer(Modifier.height(24.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Image(painterResource(R.drawable.server), null, Modifier.size(36.dp))
                    Text("Home Server", fontWeight = FontWeight.SemiBold)
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(if (api == null) "Connect to Home Server" else "Sign in", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
                    Secondary(api?.address ?: "Enter the address you use to open your dashboard.")
                }
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (api == null) {
                            OutlinedTextField(input, { input = it }, label = { Text("Server address") },
                                placeholder = { Text("192.168.1.15:8080") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                                enabled = !busy, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
                            Secondary("Use your private IP on trusted Wi-Fi, or enter the full HTTPS URL for remote access.")
                        } else {
                            OutlinedTextField(password, { password = it }, label = { Text("Dashboard password") },
                                singleLine = true, modifier = Modifier.fillMaxWidth(), enabled = !busy,
                                visualTransformation = PasswordVisualTransformation(),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
                        }
                        error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                        Button(onClick = {
                            busy = true
                            error = null
                            scope.launch {
                                try {
                                    val connection = api
                                    if (connection == null) {
                                        val address = serverAddress(input)
                                        val candidate = ServerApi(address)
                                        candidate.probe()
                                        save(address)
                                        api = candidate
                                    } else {
                                        connection.login(password)
                                        password = ""
                                        signedIn = true
                                    }
                                } catch (cancelled: CancellationException) { throw cancelled }
                                catch (failure: Exception) { error = problem(failure) }
                                finally { busy = false }
                            }
                        }, enabled = !busy && (if (api == null) input.isNotBlank() else password.isNotEmpty()),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = MaterialTheme.shapes.medium) {
                            Text(if (busy) "Connecting…" else if (api == null) "Continue" else "Sign in")
                        }
                    }
                }
                if (api != null) TextButton(onClick = { api = null; password = ""; error = null }, enabled = !busy) { Text("Change server address") }
            }
        }
    }
}

private enum class Screen(val label: String) {
    Overview("Overview"), Storage("Storage"), Games("Games"), Apps("Apps"),
}
private data class PowerAction(val id: Long, val name: String, val signal: String)

@Composable
private fun Dashboard(api: ServerApi, onExpired: () -> Unit, onSignOut: () -> Unit, onChange: () -> Unit) {
    var screen by rememberSaveable { mutableStateOf(Screen.Overview) }
    var folder by rememberSaveable { mutableStateOf("") }
    var revision by remember { mutableIntStateOf(0) }
    var menu by remember { mutableStateOf(false) }
    var action by remember { mutableStateOf<PowerAction?>(null) }
    var actionBusy by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf<String?>(null) }
    var report by remember(screen, folder) { mutableStateOf<JSONObject?>(null) }
    var error by remember(screen, folder) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(api, screen, folder, revision) {
        do {
            try {
                val path = when (screen) {
                    Screen.Overview -> "/api/stats"
                    Screen.Storage -> "/api/files?path=${encoded(folder)}"
                    Screen.Games -> "/api/game-servers"
                    Screen.Apps -> "/api/apps"
                }
                report = JSONObject(api.get(path))
                error = null
            } catch (_: Unauthorized) { onExpired(); break }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (failure: Exception) { error = problem(failure); break }
            if (screen == Screen.Overview) delay(5000)
        } while (screen == Screen.Overview)
    }
    fun up() { folder = folder.substringBeforeLast('/', "") }
    BackHandler(screen == Screen.Storage && folder.isNotEmpty()) { up() }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                Screen.entries.forEach { item ->
                    NavigationBarItem(selected = screen == item, onClick = { screen = item; feedback = null },
                        icon = { ScreenIcon(item) }, label = { Text(item.label) })
                }
            }
        },
    ) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Image(painterResource(R.drawable.server), null, Modifier.size(36.dp))
                    Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
                        Text("Home Server", fontWeight = FontWeight.SemiBold)
                        Text(api.address, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Box {
                        TextButton(onClick = { menu = true }) { Text("Server") }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(text = { Text("Change address") }, onClick = { menu = false; onChange() })
                            DropdownMenuItem(text = { Text("Sign out") }, onClick = { menu = false; onSignOut() })
                        }
                    }
                }
            }
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(screen.label, Modifier.weight(1f), style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
                    TextButton(onClick = { revision++ }) { Text("Refresh") }
                }
            }
            feedback?.let { item { Secondary(it) } }
            error?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
            val data = report
            if (data == null) {
                if (error == null) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
                return@LazyColumn
            }
            when (screen) {
                Screen.Overview -> {
                    item {
                        Panel {
                            Text(data.optString("hostname", "Home Server"), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                            Secondary(data.optString("os"))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                                Canvas(Modifier.size(7.dp)) { drawCircle(Color(0xff3f9f6e)) }
                                Text("Online", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelMedium)
                            }
                        }
                    }
                    item {
                        val cpu = data.optDouble("cpu_usage", 0.0)
                        val used = data.optLong("mem_used")
                        val total = data.optLong("mem_total")
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Box(Modifier.weight(1f)) {
                                Metric("CPU load", String.format(Locale.getDefault(), "%.0f%%", cpu), (cpu / 100).toFloat(), "Processor")
                            }
                            Box(Modifier.weight(1f)) {
                                Metric("Memory", size(used), fraction(used, total), "of ${size(total)}")
                            }
                        }
                    }
                    items(data.optJSONArray("disks").objects()) { disk ->
                        val total = disk.optLong("total")
                        val used = total - disk.optLong("free")
                        Metric(disk.optString("mount"), size(used), fraction(used, total), "of ${size(total)}")
                    }
                    item { Panel { Secondary("Uptime"); Text("${data.optLong("uptime") / 3600}h ${data.optLong("uptime") / 60 % 60}m") } }
                }
                Screen.Storage -> {
                    item {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (folder.isNotEmpty()) TextButton(onClick = { up() }) { Text("Up") }
                            Secondary(if (folder.isEmpty()) "Shared files" else "/$folder")
                        }
                    }
                    val entries = data.optJSONArray("items").objects()
                    if (entries.isEmpty()) item { Secondary("This folder is empty.") }
                    items(entries) { file ->
                        val name = file.optString("name")
                        if (file.optBoolean("dir")) {
                            Card(onClick = { folder = if (folder.isEmpty()) name else "$folder/$name" },
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                                Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(name, Modifier.weight(1f), fontWeight = FontWeight.Medium)
                                    Text("›", style = MaterialTheme.typography.titleLarge)
                                }
                            }
                        } else Panel { Text(name); Secondary(size(file.optLong("size"))) }
                    }
                }
                Screen.Games -> {
                    val games = data.optJSONArray("servers").objects()
                    if (games.isEmpty()) item { Secondary(if (data.optBoolean("configured")) "No game servers yet." else "Connect Pterodactyl from the web dashboard to see your games here.") }
                    items(games) { game ->
                        val name = game.optString("name")
                        Panel {
                            Text(name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            game.optString("address").takeUnless { it == "null" || it.isBlank() }?.let { Secondary(it) }
                            game.optJSONObject("limits")?.let {
                                Secondary("CPU ${it.optInt("cpu")}% · ${it.optInt("memory")} MiB RAM")
                            }
                            if (data.optBoolean("client_enabled")) Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                for (signal in listOf("start", "restart", "stop")) TextButton(enabled = !actionBusy, onClick = {
                                    action = PowerAction(game.getLong("id"), name, signal)
                                }) { Text(signal.replaceFirstChar { it.uppercase() }) }
                            }
                        }
                    }
                }
                Screen.Apps -> {
                    val apps = data.optJSONArray("apps").objects()
                    if (apps.isEmpty()) item { Secondary("No apps available.") }
                    items(apps) { app ->
                        Panel {
                            Text(app.optString("name"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            Secondary(app.optString("about"))
                            if (app.optBoolean("installed")) Secondary(if (app.optBoolean("running")) "Running" else "Stopped")
                        }
                    }
                }
            }
        }
    }
    action?.let { request ->
        AlertDialog(onDismissRequest = { action = null },
            title = { Text("${request.signal.replaceFirstChar { it.uppercase() }} ${request.name}?") },
            text = { Text(if (request.signal == "start") "This starts the game server." else "Connected players will be disconnected.") },
            dismissButton = { TextButton(onClick = { action = null }) { Text("Cancel") } },
            confirmButton = {
                TextButton(onClick = {
                    action = null
                    actionBusy = true
                    scope.launch {
                        try {
                            api.power(request.id, request.signal)
                            feedback = "Power request sent."
                            revision++
                        } catch (_: Unauthorized) { onExpired() }
                        catch (cancelled: CancellationException) { throw cancelled }
                        catch (failure: Exception) { feedback = problem(failure) }
                        finally { actionBusy = false }
                    }
                }) { Text("Confirm") }
            })
    }
}

@Composable
private fun ScreenIcon(screen: Screen) {
    val color = LocalContentColor.current
    Canvas(Modifier.size(23.dp)) {
        val unit = size.width / 24
        fun line(x: Int, y: Int, x2: Int, y2: Int) =
            drawLine(color, Offset(x * unit, y * unit), Offset(x2 * unit, y2 * unit), 2 * unit)
        fun box(x: Int, y: Int, width: Int, height: Int) =
            drawRoundRect(color, Offset(x * unit, y * unit), Size(width * unit, height * unit),
                CornerRadius(2 * unit), style = Stroke(1.8f * unit))
        when (screen) {
            Screen.Overview -> { line(4, 19, 4, 5); line(4, 19, 21, 19); line(6, 14, 10, 10); line(10, 10, 14, 13); line(14, 13, 20, 6) }
            Screen.Storage -> { box(3, 7, 18, 13); line(4, 5, 11, 5); line(11, 5, 13, 7) }
            Screen.Games -> { box(2, 6, 20, 13); line(6, 12, 12, 12); line(9, 9, 9, 15); drawCircle(color, unit, Offset(16 * unit, 11 * unit)); drawCircle(color, unit, Offset(19 * unit, 14 * unit)) }
            Screen.Apps -> { for (x in listOf(4, 14)) for (y in listOf(4, 14)) box(x, y, 6, 6) }
        }
    }
}

@Composable
private fun Panel(content: @Composable ColumnScope.() -> Unit) {
    OutlinedCard(Modifier.fillMaxWidth(), colors = CardDefaults.outlinedCardColors(
        containerColor = MaterialTheme.colorScheme.surface,
    )) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp), content = content)
    }
}

@Composable
private fun Metric(label: String, value: String, progress: Float, detail: String) = Panel {
    Secondary(label)
    Text(value, style = MaterialTheme.typography.headlineSmall.copy(letterSpacing = (-0.65).sp), fontWeight = FontWeight.SemiBold)
    val track = MaterialTheme.colorScheme.surfaceVariant
    val fill = MaterialTheme.colorScheme.primary
    Box(Modifier.fillMaxWidth().padding(vertical = 4.dp).height(5.dp).clip(RoundedCornerShape(8.dp)).background(track)) {
        Box(Modifier.fillMaxWidth(progress.coerceIn(0f, 1f)).fillMaxHeight().background(fill))
    }
    if (detail.isNotBlank()) Secondary(detail)
}

@Composable
private fun Secondary(text: String) {
    Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
}

private fun fraction(used: Long, total: Long) = if (total > 0) used.toFloat() / total else 0f
private fun size(bytes: Long): String {
    val unit = listOf("B", "KiB", "MiB", "GiB", "TiB")
    var value = bytes.toDouble()
    var index = 0
    while (value >= 1024 && index < unit.lastIndex) { value /= 1024; index++ }
    return String.format(Locale.getDefault(), if (index == 0) "%.0f %s" else "%.1f %s", value, unit[index])
}
private fun JSONArray?.objects(): List<JSONObject> =
    if (this == null) emptyList() else (0 until length()).mapNotNull(::optJSONObject)

private fun problem(error: Exception): String = when (error) {
    is java.net.SocketTimeoutException -> "The server took too long to respond. Check the address and your connection."
    is java.net.ConnectException, is java.net.UnknownHostException -> "Couldn’t reach the server. Check the address and your connection."
    is javax.net.ssl.SSLException -> "Couldn’t verify the HTTPS connection."
    is org.json.JSONException -> "This address didn’t return a Home Server response."
    else -> error.message ?: "Something went wrong."
}
