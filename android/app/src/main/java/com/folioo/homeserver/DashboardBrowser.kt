package com.folioo.homeserver

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.core.view.doOnLayout

/** Loads the server's own dashboard on its original origin, including its session and API. */
internal class DashboardBrowser(
    private val context: Context,
    private val address: String,
    requestMicrophone: ((Boolean) -> Unit) -> Unit,
    launchPicker: (Array<String>) -> Unit,
    private val saveLocalDownload: (LocalDownload) -> Unit,
    private val onLoading: (Boolean) -> Unit,
    private val onError: (String?) -> Unit,
) {
    private val origin = Uri.parse(address)
    private val voice = VoiceBridge(context, requestMicrophone)
    private val cookies = CookieManager.getInstance()
    private var fileSelection: ValueCallback<Array<Uri>>? = null
    private var multipleFiles = false

    val view = WebView(context).apply {
        settings.javaScriptEnabled = true
        settings.useWideViewPort = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = false
        settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        cookies.setAcceptThirdPartyCookies(this, false)
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                if (sameOrigin(request.url)) {
                    if (request.method == "GET" && request.url.path == "/api/files/download") {
                        queueDownload(request.url.toString(), view.settings.userAgentString, null, null)
                        return true
                    }
                    return false
                }
                if (request.url.scheme in listOf("https", "http") && request.hasGesture()) {
                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                        .onFailure { showMessage("No browser could open this link.") }
                }
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                voice.disconnect()
                onError(null)
                onLoading(true)
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (sameOrigin(Uri.parse(url))) {
                    view.evaluateJavascript(VIEWPORT_FALLBACK, null)
                    voice.connect(view, origin)
                }
                onLoading(false)
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) fail("Couldn’t open Home Server. Check the address and connection.")
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame) fail("The server returned HTTP ${response.statusCode}.")
            }
        }
        webChromeClient = object : WebChromeClient() {
            // Live conversations: the microphone, only for the owner's own server.
            override fun onPermissionRequest(request: PermissionRequest) {
                val microphone = PermissionRequest.RESOURCE_AUDIO_CAPTURE
                if (!sameOrigin(request.origin) || microphone !in request.resources) {
                    request.deny()
                    return
                }
                requestMicrophone { granted -> if (granted) request.grant(arrayOf(microphone)) else request.deny() }
            }

            override fun onShowFileChooser(
                webView: WebView,
                callback: ValueCallback<Array<Uri>>,
                parameters: FileChooserParams,
            ): Boolean {
                finishFileSelection(emptyList())
                fileSelection = callback
                multipleFiles = parameters.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val mimeTypes = parameters.acceptTypes
                    .flatMap { it.split(',') }.map(String::trim).filter { '/' in it }
                runCatching { launchPicker(mimeTypes.ifEmpty { listOf("*/*") }.toTypedArray()) }
                    .onFailure {
                        finishFileSelection(emptyList())
                        showMessage("Couldn’t open the Android file picker.")
                    }
                return true
            }
        }
        setDownloadListener { url, agent, disposition, mime, _ ->
            queueDownload(url, agent, disposition, mime)
        }
        doOnLayout { loadUrl(address) }
    }

    fun finishFileSelection(files: List<Uri>) {
        val callback = fileSelection
        fileSelection = null
        val documents = files.filter { it.scheme == "content" }
        val selected = if (multipleFiles) documents else documents.take(1)
        callback?.onReceiveValue(selected.takeIf { it.isNotEmpty() }?.toTypedArray())
    }

    fun goBack(): Boolean {
        if (!view.canGoBack()) return false
        view.goBack()
        return true
    }

    fun reload() = view.reload()

    fun setForeground(active: Boolean) = voice.setForeground(active)

    fun close() {
        voice.close()
        finishFileSelection(emptyList())
        view.stopLoading()
        view.destroy()
    }

    private fun sameOrigin(uri: Uri) =
        uri.scheme == origin.scheme && uri.host.equals(origin.host, ignoreCase = true) &&
            effectivePort(uri) == effectivePort(origin) && uri.userInfo == null

    private fun effectivePort(uri: Uri) =
        if (uri.port != -1) uri.port else if (uri.scheme == "https") 443 else 80

    private fun fail(message: String) {
        onLoading(false)
        onError(message)
    }

    private fun queueDownload(url: String, agent: String?, disposition: String?, mime: String?) {
        val uri = Uri.parse(url)
        if (!sameOrigin(uri)) {
            showMessage("Open this link in your browser to download it.")
            return
        }
        val suggestedName = if (uri.path == "/api/files/download") {
            uri.getQueryParameter("path")?.substringAfterLast('/')
        } else null
        val filename = (suggestedName ?: URLUtil.guessFileName(url, disposition, mime))
            .map { if (it == '/' || it.code == 92 || it.isISOControl()) '_' else it }
            .joinToString("")
            .takeIf { it.isNotBlank() && it != "." && it != ".." } ?: "download"
        if (uri.scheme == "http") {
            saveLocalDownload(LocalDownload(url, filename, agent, cookies.getCookie(url)))
            return
        }
        runCatching {
            val request = DownloadManager.Request(uri)
                .setTitle(filename)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
            } else {
                request.setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, filename)
            }
            mime?.let(request::setMimeType)
            agent?.let { request.addRequestHeader("User-Agent", it) }
            cookies.getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
            context.getSystemService(DownloadManager::class.java).enqueue(request)
        }.onSuccess { showMessage("Downloading to Downloads.") }
            .onFailure { showMessage("Couldn’t start the download.") }
    }

    private companion object {
        // Some WebView builds report zero for viewport units even after the view has a size.
        // Keep the dashboard's layout tied to the measured viewport in that case only.
        val VIEWPORT_FALLBACK = """
            (() => {
                if (document.getElementById('hs-android-viewport')) return;
                const probe = document.createElement('div');
                probe.style.cssText = 'position:fixed;visibility:hidden;height:100dvh';
                document.body.append(probe);
                const needsFallback = probe.offsetHeight === 0;
                probe.remove();
                if (!needsFallback) return;
                const style = document.createElement('style');
                style.id = 'hs-android-viewport';
                style.textContent = `
                    .shell { height: var(--hs-viewport); }
                    .login { min-height: var(--hs-viewport); }
                    .chat, .chat-wrap { height: calc(var(--hs-viewport) - 56px); }
                    .term-wrap { height: calc(var(--hs-viewport) - 104px); }
                    .vnc { height: calc(var(--hs-viewport) - 166px); }
                    .logs-box { max-height: calc(var(--hs-viewport) - 220px); }
                    @media (max-width: 760px) {
                        .chat, .chat-wrap { height: calc(var(--hs-viewport) - 52px); }
                        .term-wrap, .vnc { height: calc(var(--hs-viewport) - 84px); }
                    }
                `;
                document.head.append(style);
                const resize = () => document.documentElement.style.setProperty(
                    '--hs-viewport', (window.visualViewport?.height || window.innerHeight) + 'px');
                window.addEventListener('resize', resize);
                window.visualViewport?.addEventListener('resize', resize);
                resize();
            })();
        """.trimIndent()
    }

    private fun showMessage(message: String) = Toast.makeText(context, message, Toast.LENGTH_LONG).show()
}
