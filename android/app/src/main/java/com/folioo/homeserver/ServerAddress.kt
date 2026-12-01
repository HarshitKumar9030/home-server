package com.folioo.homeserver

import java.net.URI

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
