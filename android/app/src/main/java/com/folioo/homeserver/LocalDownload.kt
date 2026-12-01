package com.folioo.homeserver

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URI

/** Direct LAN transfers also work when Wi-Fi has no validated internet connection. */
internal class LocalDownload(
    private val url: String,
    val filename: String,
    private val agent: String?,
    private val cookie: String?,
) {
    suspend fun save(resolver: ContentResolver, destination: Uri) = withContext(Dispatchers.IO) {
        val connection = URI(url).toURL().openConnection(Proxy.NO_PROXY) as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 10_000
            connection.readTimeout = 30_000
            connection.setRequestProperty("Accept-Encoding", "identity")
            agent?.let { connection.setRequestProperty("User-Agent", it) }
            cookie?.let { connection.setRequestProperty("Cookie", it) }
            if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                throw IOException("Download returned HTTP ${connection.responseCode}")
            }
            val expected = connection.getHeaderField("Content-Length")?.toLongOrNull()
            var received = 0L
            connection.inputStream.use { input ->
                val output = resolver.openOutputStream(destination, "w")
                    ?: throw IOException("Unable to open download destination")
                output.use {
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        ensureActive()
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                        received += count
                    }
                }
            }
            if (expected != null && received != expected) throw IOException("Download ended early")
        } catch (failure: Exception) {
            runCatching { DocumentsContract.deleteDocument(resolver, destination) }
            throw failure
        } finally {
            connection.disconnect()
        }
    }
}
