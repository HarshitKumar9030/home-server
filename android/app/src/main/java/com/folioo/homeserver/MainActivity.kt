package com.folioo.homeserver

import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private var dashboard: DashboardBrowser? = null
    private val filePicker = registerForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { files -> dashboard?.finishFileSelection(files) }

    private var microphoneResult: ((Boolean) -> Unit)? = null
    private val microphonePermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val callback = microphoneResult
        microphoneResult = null
        callback?.invoke(granted)
    }

    private fun requestMicrophone(callback: (Boolean) -> Unit) {
        val permission = android.Manifest.permission.RECORD_AUDIO
        if (checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            callback(true)
        } else {
            if (microphoneResult != null) return
            microphoneResult = callback
            microphonePermission.launch(permission)
        }
    }

    private var pendingDownload: LocalDownload? = null
    private val saveFile = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { destination ->
        val download = pendingDownload
        pendingDownload = null
        if (destination != null && download != null) lifecycleScope.launch {
            showTransferMessage("Downloading ${download.filename}…")
            try {
                download.save(contentResolver, destination)
                showTransferMessage("Saved ${download.filename}.")
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                showTransferMessage("Download failed. Check your connection and available storage.")
            }
        }
    }

    private fun saveLocalDownload(download: LocalDownload) {
        if (pendingDownload != null) return
        pendingDownload = download
        runCatching { saveFile.launch(download.filename) }.onFailure {
            pendingDownload = null
            showTransferMessage("Couldn’t open the Android save dialog.")
        }
    }

    private fun showTransferMessage(message: String) =
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val preferences = getSharedPreferences("connection", MODE_PRIVATE)
        setContent {
            val dark = isSystemInDarkTheme()
            val palette = if (dark) darkColorScheme(
                primary = Color(0xfff58fb5), onPrimary = Color(0xff381326),
                background = Color(0xff161013), surface = Color(0xff211a1e),
                onSurface = Color(0xfff3ebe6), onSurfaceVariant = Color(0xffc4b7ba),
                outline = Color(0xff82747b), outlineVariant = Color(0xff3a3035),
            ) else lightColorScheme(
                primary = Color(0xffa62855), onPrimary = Color.White,
                background = Color(0xfff7f3ee), surface = Color(0xfffffdfa),
                onSurface = Color(0xff2a1f24), onSurfaceVariant = Color(0xff6d6164),
                outline = Color(0xff897c80), outlineVariant = Color(0xffe7dfd8),
            )
            MaterialTheme(colorScheme = palette) {
                var input by rememberSaveable { mutableStateOf(preferences.getString("address", "").orEmpty()) }
                var address by rememberSaveable { mutableStateOf<String?>(null) }
                Surface(Modifier.fillMaxSize(), color = palette.background) {
                    Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding()) {
                        val connected = address
                        if (connected == null) {
                            ConnectScreen(input, { input = it }) {
                                preferences.edit().putString("address", it).apply()
                                address = it
                            }
                        } else {
                            key(connected) {
                                Dashboard(connected) { address = null }
                            }
                        }
                    }
                }
            }
        }
    }

    @Composable
    private fun ColumnScope.Dashboard(address: String, changeServer: () -> Unit) {
        val colors = MaterialTheme.colorScheme
        var error by remember { mutableStateOf<String?>(null) }
        var loading by remember { mutableStateOf(true) }
        BackHandler {
            if (dashboard?.goBack() != true) changeServer()
        }
        Row(
            Modifier.fillMaxWidth().background(colors.surface).padding(start = 16.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Image(painterResource(R.drawable.server), null, Modifier.size(24.dp))
            Text(address.substringAfter("://"), Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            TextButton(onClick = changeServer) { Text("Change server") }
        }
        HorizontalDivider(color = colors.outlineVariant)
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        error?.let { message ->
            Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(message, Modifier.weight(1f), color = colors.error)
                TextButton(onClick = { error = null; dashboard?.reload() }) { Text("Retry") }
            }
        }
        AndroidView(
            modifier = Modifier.fillMaxWidth().weight(1f),
            factory = {
                DashboardBrowser(
                    context = it,
                    address = address,
                    requestMicrophone = ::requestMicrophone,
                    launchPicker = filePicker::launch,
                    saveLocalDownload = ::saveLocalDownload,
                    onLoading = { loading = it },
                    onError = { error = it },
                ).also { dashboard = it }.view
            },
            onRelease = {
                dashboard?.takeIf { browser -> browser.view === it }?.close()
                if (dashboard?.view === it) dashboard = null
            },
        )
    }

    override fun onStart() {
        super.onStart()
        dashboard?.setForeground(true)
    }

    override fun onStop() {
        dashboard?.setForeground(false)
        super.onStop()
    }

    override fun onPause() {
        dashboard?.view?.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        dashboard?.view?.onResume()
    }
}

@Composable
private fun ConnectScreen(input: String, update: (String) -> Unit, connect: (String) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val focus = LocalFocusManager.current
    var error by remember { mutableStateOf<String?>(null) }
    val submit = {
        runCatching { serverAddress(input) }.onSuccess {
            focus.clearFocus()
            connect(it)
        }.onFailure { error = it.message }
        Unit
    }
    Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp), contentAlignment = Alignment.Center) {
        Surface(
            modifier = Modifier.widthIn(max = 440.dp).fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            border = androidx.compose.foundation.BorderStroke(1.dp, colors.outlineVariant),
            color = colors.surface,
        ) {
            Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Image(painterResource(R.drawable.server), null, Modifier.size(48.dp))
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("Home Server", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                    Text("Enter your dashboard address to connect.", color = colors.onSurfaceVariant)
                }
                OutlinedTextField(
                    value = input,
                    onValueChange = { update(it); error = null },
                    label = { Text("Server address") },
                    placeholder = { Text("192.168.1.15:8080") },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                    singleLine = true,
                    isError = error != null,
                    supportingText = { Text(error ?: "Use your LAN address on Wi-Fi or an HTTPS URL for remote access.") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { submit() }),
                )
                Button(
                    onClick = submit,
                    enabled = input.isNotBlank(),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                ) { Text("Connect") }
            }
        }
    }
}
