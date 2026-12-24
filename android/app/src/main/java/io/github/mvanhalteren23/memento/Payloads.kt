package io.github.mvanhalteren23.memento

import io.github.mvanhalteren23.memento.messages.MessageRules
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/** JSON in and out of the server, and the on-phone queues. Pure (unit-tested on the JVM). */
object Payloads {
    /** A capture waiting to be sent. [clientId] makes retries and double taps harmless (server dedupes). */
    data class PendingCapture(val clientId: String, val text: String, val source: String, val capturedAt: Long)

    data class Focus(val title: String?, val count: Int)

    const val MAX_QUEUE = 200
    const val MAX_CAPTURE_CHARS = 10_000

    fun captureBody(c: PendingCapture): String =
        JSONObject()
            .put("clientId", c.clientId)
            .put("text", c.text.take(MAX_CAPTURE_CHARS))
            .put("source", c.source)
            .put("capturedAt", Instant.ofEpochMilli(c.capturedAt).toString())
            .put("context", JSONObject().put("app", "android"))
            .toString()

    fun messagesBody(list: List<MessageRules.Outgoing>): String {
        val arr = JSONArray()
        list.forEach {
            arr.put(
                JSONObject()
                    .put("id", it.id)
                    .put("app", it.app)
                    .put("conversation", it.conversation)
                    .put("sender", it.sender.take(200))
                    .put("text", it.text)
                    .put("timestamp", Instant.ofEpochMilli(it.timestamp).toString()),
            )
        }
        return JSONObject().put("messages", arr).toString()
    }

    /** The "done" ids from /api/ingest/messages (only these leave the queue). */
    fun doneIds(body: String): Set<String> {
        val arr = runCatching { JSONObject(body).optJSONArray("done") }.getOrNull() ?: return emptySet()
        return (0 until arr.length()).mapNotNull { arr.optString(it, null) }.toSet()
    }

    /** Widget focus from /api/android/focus, or from a capture / message answer. Null if absent. */
    fun focus(body: String): Focus? {
        val o = runCatching { JSONObject(body) }.getOrNull() ?: return null
        if (!o.has("count")) return null
        val f = o.optJSONObject("focus")
        val title = f?.optString("title")?.takeIf { it.isNotBlank() }
        return Focus(title, o.optInt("count", 0))
    }

    /** Small "this happened" posts that must survive being offline: a path and its JSON body. */
    data class Report(val path: String, val body: String)

    fun placeFired(placeId: String, itemIds: List<String>, at: Long): Report =
        Report("/api/android/places/fired", JSONObject().put("placeId", placeId).put("at", Instant.ofEpochMilli(at).toString()).put("itemIds", JSONArray(itemIds)).toString())

    fun itemDone(itemId: String): Report = Report("/api/items/$itemId/done", "{}")

    fun encodeReports(list: List<Report>): String {
        val arr = JSONArray()
        list.takeLast(MAX_QUEUE).forEach { arr.put(JSONObject().put("path", it.path).put("body", it.body)) }
        return arr.toString()
    }

    fun decodeReports(s: String): List<Report> {
        val arr = runCatching { JSONArray(s) }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let { o -> o.optString("path").takeIf { it.startsWith("/api/") }?.let { Report(it, o.optString("body")) } } }
    }

    data class Me(val name: String, val role: String, val canSendMessages: Boolean, val partnerNames: Set<String>)

    fun me(body: String): Me? {
        val o = runCatching { JSONObject(body) }.getOrNull() ?: return null
        val name = o.optString("name").takeIf { it.isNotBlank() } ?: return null
        val names = o.optJSONArray("partnerNames")
        return Me(
            name = name,
            role = o.optString("role"),
            canSendMessages = o.optBoolean("canSendMessages", false),
            partnerNames = if (names == null) emptySet() else (0 until names.length()).mapNotNull { names.optString(it, null) }.toSet(),
        )
    }

    // ---- queues (stored as JSON strings in SharedPreferences) ----

    fun encodeCaptures(list: List<PendingCapture>): String {
        val arr = JSONArray()
        list.takeLast(MAX_QUEUE).forEach {
            arr.put(JSONObject().put("clientId", it.clientId).put("text", it.text).put("source", it.source).put("capturedAt", it.capturedAt))
        }
        return arr.toString()
    }

    fun decodeCaptures(s: String): List<PendingCapture> {
        val arr = runCatching { JSONArray(s) }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("clientId").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            PendingCapture(id, o.optString("text"), o.optString("source", "phone"), o.optLong("capturedAt"))
        }
    }

    fun encodeMessages(list: List<MessageRules.Outgoing>): String {
        val arr = JSONArray()
        list.takeLast(MAX_QUEUE).forEach {
            arr.put(
                JSONObject().put("id", it.id).put("app", it.app).put("conversation", it.conversation)
                    .put("sender", it.sender).put("text", it.text).put("timestamp", it.timestamp),
            )
        }
        return arr.toString()
    }

    fun decodeMessages(s: String): List<MessageRules.Outgoing> {
        val arr = runCatching { JSONArray(s) }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            MessageRules.Outgoing(id, o.optString("app"), o.optString("conversation"), o.optString("sender"), o.optString("text"), o.optLong("timestamp"))
        }
    }

    /** Text shared from another app: subject and text, de-duplicated (many apps repeat the URL). */
    fun sharedText(subject: String?, text: String?): String {
        val parts = listOfNotNull(subject?.trim(), text?.trim()).filter { it.isNotEmpty() }
        if (parts.size == 2 && (parts[1].contains(parts[0]) || parts[0].contains(parts[1]))) return parts.maxBy { it.length }
        return parts.joinToString("\n").take(MAX_CAPTURE_CHARS)
    }

    private val TOKEN = Regex("^mdt1_[A-Za-z0-9_-]{43}$")

    /** The token from memento://link?token=… (only the token: the server address is fixed in the app). */
    fun linkToken(scheme: String?, host: String?, token: String?): String? {
        if (scheme != "memento" || host != "link") return null
        return token?.takeIf { TOKEN.matches(it) }
    }
}
