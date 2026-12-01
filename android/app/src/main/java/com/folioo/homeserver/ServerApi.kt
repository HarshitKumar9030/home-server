package com.folioo.homeserver

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import java.net.Proxy

internal fun serverAddress(input: String): String {
    val value = input.trim()
    require(value.isNotEmpty()) { "Enter your server address." }
    val candidate = if ("://" in value) value
        else if (value.substringBefore(':').matches(Regex("[0-9]+(\\.[0-9]+){3}"))) "http://$value"
        else "https://$value"
    val uri = runCatching { URI(candidate) }.getOrNull()
    require(uri != null && uri.host != null && uri.rawUserInfo == null && uri.rawQuery == null &&
        uri.rawFragment == null && uri.rawPath in listOf("", "/") && (uri.port == -1 || uri.port in 1..65535)) {
        "Enter a server address with an optional port."
    }
    val scheme = uri.scheme.lowercase()
    require(scheme == "https" || scheme == "http") { "Use an HTTP or HTTPS address." }
    if (scheme == "http") {
        val ip = uri.host.split('.').map { it.toIntOrNull() ?: -1 }
        require(ip.size == 4 && ip.all { it in 0..255 } && (
            ip[0] == 10 || (ip[0] == 192 && ip[1] == 168) ||
                (ip[0] == 172 && ip[1] in 16..31) || (ip[0] == 100 && ip[1] in 64..127)
            )) { "Use HTTPS for hostnames and public addresses. For local HTTP, enter the server’s private IPv4 address." }
    }
    val port = if (scheme == "http" && uri.port == -1) 8080 else uri.port
    return URI(scheme, null, uri.host, port, null, null, null).toASCIIString()
}

internal class ServerApi(val address: String) {
    @Volatile private var session: String? = null

    suspend fun probe() {
        val response = request("/api/stats", allowUnauthorized = true)
        if (response.isNotEmpty() && !JSONObject(response).has("hostname")) {
            throw IOException("This address didn’t return Home Server system information.")
        }
    }

    suspend fun login(password: String) {
        request("/api/login", JSONObject().put("password", password), login = true)
    }

    suspend fun get(path: String): String = request(path)

    suspend fun power(id: Long, signal: String) {
        request("/api/game-servers/$id/power", JSONObject().put("signal", signal))
    }

    suspend fun logout() {
        try { request("/api/logout", JSONObject()) } finally { session = null }
    }

    private suspend fun request(
        path: String,
        payload: JSONObject? = null,
        login: Boolean = false,
        allowUnauthorized: Boolean = false,
    ): String = withContext(Dispatchers.IO) {
        val url = URI(address + path).toURL()
        val connection = url.openConnection(Proxy.NO_PROXY) as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 8_000
            connection.readTimeout = 12_000
            connection.setRequestProperty("Accept", "application/json")
            session?.let { connection.setRequestProperty("Cookie", it) }
            if (payload != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            if (status == 401 && allowUnauthorized) return@withContext ""
            if (status == 401) throw Unauthorized(login)
            if (status !in 200..299) throw IOException("Server returned HTTP $status.")
            if (login) {
                session = connection.headerFields.entries
                    .filter { it.key.equals("Set-Cookie", ignoreCase = true) }
                    .flatMap { it.value }.firstOrNull { it.startsWith("hs_session=") &&
                        (url.protocol == "https" || it.split(';').none { attr -> attr.trim().equals("Secure", true) }) }
                    ?.substringBefore(';')
                    ?: throw IOException("The server did not issue a usable session. Try its HTTPS address.")
            }
            if (status == 204) "" else connection.inputStream.bufferedReader().use { it.readText() }
        } finally {
            connection.disconnect()
        }
    }
}

internal class Unauthorized(login: Boolean) :
    IOException(if (login) "That password didn’t match." else "Your session expired. Sign in again.")

internal fun encoded(value: String): String = URLEncoder.encode(value, "UTF-8")
