package io.github.mvanhalteren23.memento

import io.github.mvanhalteren23.memento.messages.MessageRules
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

object Payloads {
    private const val MAX_CAPTURE_CHARS = 10_000
    private const val MAX_QUEUE = 200
    private val TOKEN = Regex("^mdt1_[A-Za-z0-9_-]{43}$")

    // Regex to split brain dumps on newlines, bullet prefixes, or "and also"
    private val BRAIN_DUMP_LINE_PREFIX = Regex("^\\s*(?:[-*•]|\\d+[.)])\\s*")

    data class Focus(
        val title: String?,
        val count: Int,
        val id: String? = null
    )

    data class Me(
        val name: String,
        val role: String,
        val canSendMessages: Boolean,
        val partnerNames: Set<String>
    )

    data class ExtractedSuggestion(
        val id: String,
        val title: String,
        val sender: String,
        val app: String
    )

    data class PendingCapture(
        val clientId: String,
        val text: String,
        val source: String,
        val capturedAt: Long,
        val placement: String = "inbox",   // "inbox" | "today"
        val energy: String = "normal",     // "quick" | "normal"
        val imageBase64: String? = null
    )

    fun splitBrainDump(raw: String): List<String> {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return emptyList()

        val lines = trimmed.lines()
            .map { it.replace(BRAIN_DUMP_LINE_PREFIX, "").trim() }
            .filter { it.isNotEmpty() }

        if (lines.size > 1) return lines

        // Also check if a single-line voice dictation used explicit "and also" / "next item" separators
        val spokenParts = trimmed.split(Regex("\\b(?:and also|next item|also remember to)\\b", RegexOption.IGNORE_CASE))
            .map { it.trim().trim(',', ';', '.') }
            .filter { it.length >= 3 }

        return if (spokenParts.size > 1) spokenParts else listOf(trimmed)
    }

    fun captureBody(c: PendingCapture): String {
        return JSONObject().apply {
            put("clientId", c.clientId)
            put("text", c.text.take(MAX_CAPTURE_CHARS))
            put("source", c.source)
            put("capturedAt", Instant.ofEpochMilli(c.capturedAt).toString())
            put("placement", c.placement)
            put("energy", c.energy)
            if (!c.imageBase64.isNullOrBlank()) {
                put("imageBase64", c.imageBase64)
                put("imageMimeType", "image/jpeg")
            }
            put("context", JSONObject().apply {
                put("app", "android")
                put("version", BuildConfig.VERSION_NAME)
            })
        }.toString()
    }

    fun messagesBody(list: List<MessageRules.Outgoing>): String {
        val arr = JSONArray()
        list.forEach { m ->
            arr.put(JSONObject().apply {
                put("id", m.id)
                put("app", m.app)
                put("conversation", m.conversation)
                put("sender", m.sender.take(200))
                put("text", m.text)
                put("timestamp", Instant.ofEpochMilli(m.timestamp).toString())
            })
        }
        return JSONObject().put("messages", arr).toString()
    }

    fun doneIds(body: String): Set<String> {
        val arr = runCatching { JSONObject(body).optJSONArray("done") }.getOrNull() ?: return emptySet()
        return (0 until arr.length()).mapNotNull { i ->
            arr.optString(i).takeIf { it.isNotBlank() }
        }.toSet()
    }

    fun extractedSuggestions(body: String): List<ExtractedSuggestion> {
        val arr = runCatching { JSONObject(body).optJSONArray("suggestions") }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val title = o.optString("title").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            ExtractedSuggestion(
                id = id,
                title = title,
                sender = o.optString("sender", "Someone"),
                app = o.optString("app", "chat")
            )
        }
    }

    fun focus(body: String): Focus? {
        val root = runCatching { JSONObject(body) }.getOrNull() ?: return null
        val o = if (root.has("count") || root.has("title")) root else root.optJSONObject("focus") ?: return null
        val title = o.optString("title").takeIf { it.isNotBlank() && it != "null" }
        val id = o.optString("id").takeIf { it.isNotBlank() && it != "null" }
        val count = o.optInt("count", if (title != null) 1 else 0)
        return Focus(title = title, count = count, id = id)
    }

    fun me(body: String): Me? {
        val o = runCatching { JSONObject(body) }.getOrNull() ?: return null
        val name = o.optString("name").takeIf { it.isNotBlank() } ?: return null
        val role = o.optString("role", "owner")
        val canSend = o.optBoolean("canSendMessages", role == "owner")
        val arr = o.optJSONArray("partnerNames")
        val partners = if (arr == null) {
            emptySet()
        } else {
            (0 until arr.length()).mapNotNull { i ->
                arr.optString(i).trim().takeIf { it.isNotEmpty() }
            }.toSet()
        }
        return Me(name = name, role = role, canSendMessages = canSend, partnerNames = partners)
    }

    fun encodeCaptures(list: List<PendingCapture>): String {
        val arr = JSONArray()
        list.takeLast(MAX_QUEUE).forEach { c ->
            arr.put(JSONObject().apply {
                put("clientId", c.clientId)
                put("text", c.text)
                put("source", c.source)
                put("capturedAt", c.capturedAt)
                put("placement", c.placement)
                put("energy", c.energy)
                if (!c.imageBase64.isNullOrBlank()) {
                    put("imageBase64", c.imageBase64)
                }
            })
        }
        return arr.toString()
    }

    fun decodeCaptures(s: String): List<PendingCapture> {
        val arr = runCatching { JSONArray(s) }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("clientId").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val text = o.optString("text")
            val image = o.optString("imageBase64").takeIf { it.isNotBlank() }
            if (text.isBlank() && image == null) return@mapNotNull null
            PendingCapture(
                clientId = id,
                text = text,
                source = o.optString("source", "phone"),
                capturedAt = o.optLong("capturedAt", System.currentTimeMillis()),
                placement = o.optString("placement", "inbox"),
                energy = o.optString("energy", "normal"),
                imageBase64 = image
            )
        }
    }

    fun encodeMessages(list: List<MessageRules.Outgoing>): String {
        val arr = JSONArray()
        list.takeLast(MAX_QUEUE).forEach { m ->
            arr.put(JSONObject().apply {
                put("id", m.id)
                put("app", m.app)
                put("conversation", m.conversation)
                put("sender", m.sender)
                put("text", m.text)
                put("timestamp", m.timestamp)
            })
        }
        return arr.toString()
    }

    fun decodeMessages(s: String): List<MessageRules.Outgoing> {
        val arr = runCatching { JSONArray(s) }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = o.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            MessageRules.Outgoing(
                id = id,
                app = o.optString("app"),
                conversation = o.optString("conversation"),
                sender = o.optString("sender"),
                text = o.optString("text"),
                timestamp = o.optLong("timestamp")
            )
        }
    }

    fun linkToken(scheme: String?, host: String?, token: String?): String? {
        if (scheme != "memento" || host != "link" || token == null) return null
        return token.takeIf { TOKEN.matches(it) }
    }

    fun sharedText(subject: String?, text: String?): String {
        val parts = listOfNotNull(subject?.trim(), text?.trim()).filter { it.isNotEmpty() }
        if (parts.size == 2) {
            if (parts[1].contains(parts[0])) return parts[1].take(MAX_CAPTURE_CHARS)
            if (parts[0].contains(parts[1])) return parts[0].take(MAX_CAPTURE_CHARS)
        }
        return parts.joinToString("\n").take(MAX_CAPTURE_CHARS)
    }
}
