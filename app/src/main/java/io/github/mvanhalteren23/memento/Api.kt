package io.github.mvanhalteren23.memento

import java.net.HttpURLConnection
import java.net.URL

class Api(
    private val token: String?,
    private val base: String = BuildConfig.MEMENTO_URL.trimEnd('/')
) {
    data class Response(val code: Int, val body: String) {
        val ok: Boolean get() = code in 200 until 300
    }

    fun get(path: String): Response = call("GET", path, null)

    fun post(path: String, json: String): Response = call("POST", path, json)

    private fun call(method: String, path: String, json: String?): Response {
        val conn = (URL("$base$path").openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = 30_000
            instanceFollowRedirects = false
            setRequestProperty("Accept", "application/json")
            if (!token.isNullOrBlank()) {
                setRequestProperty("Authorization", "Bearer $token")
            }
            if (json != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
        }
        return try {
            if (json != null) {
                conn.outputStream.use { out ->
                    out.write(json.toByteArray(Charsets.UTF_8))
                }
            }
            val code = conn.responseCode
            val stream = if (code in 200 until 400) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText().take(200_000) } ?: ""
            Response(code, body)
        } finally {
            conn.disconnect()
        }
    }
}
