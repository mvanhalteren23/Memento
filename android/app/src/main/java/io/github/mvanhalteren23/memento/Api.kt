package io.github.mvanhalteren23.memento

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Tiny JSON client for Memento. The base URL is fixed at build time; the token is per device. */
class Api(private val token: String?, private val base: String = BuildConfig.MEMENTO_URL.trimEnd('/')) {
    data class Response(val code: Int, val body: String) {
        val ok: Boolean get() = code in 200..299
    }

    @Throws(IOException::class)
    fun get(path: String): Response = call("GET", path, null)

    @Throws(IOException::class)
    fun post(path: String, json: String): Response = call("POST", path, json)

    private fun call(method: String, path: String, json: String?): Response {
        val conn = URL(base + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 15_000
            conn.readTimeout = 30_000
            conn.instanceFollowRedirects = false // never send the token somewhere else
            conn.setRequestProperty("Accept", "application/json")
            if (token != null) conn.setRequestProperty("Authorization", "Bearer $token")
            if (json != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.outputStream.use { it.write(json.toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..399) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText().take(200_000) } ?: ""
            return Response(code, body)
        } finally {
            conn.disconnect()
        }
    }
}
