package io.github.mvanhalteren23.memento

import android.content.Context
import android.os.PowerManager
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.updateAll
import io.github.mvanhalteren23.memento.messages.MessageRules
import io.github.mvanhalteren23.memento.widget.MementoWidget
import org.json.JSONObject
import java.time.LocalTime
import java.time.ZoneId

object Sync {
    private const val FOCUS_MAX_AGE_MS = 30 * 60 * 1000L
    private val lock = Any()

    enum class Outcome { DONE, RETRY, STOP }

    fun queueCapture(ctx: Context, c: Payloads.PendingCapture) {
        synchronized(lock) {
            val prefs = Prefs(ctx)
            val list = Payloads.decodeCaptures(prefs.captureQueue)
                .filter { it.clientId != c.clientId } + c
            prefs.captureQueue = Payloads.encodeCaptures(list)
        }
    }

    fun queueMessages(ctx: Context, msgs: List<MessageRules.Outgoing>) {
        synchronized(lock) {
            val prefs = Prefs(ctx)
            val existing = Payloads.decodeMessages(prefs.messageQueue)
            val ids = existing.map { it.id }.toSet()
            val added = msgs.filter { it.id !in ids }
            prefs.messageQueue = Payloads.encodeMessages(existing + added)
        }
    }

    fun pendingCaptures(ctx: Context): Int {
        return Payloads.decodeCaptures(Prefs(ctx).captureQueue).size
    }

    fun flushCaptures(ctx: Context): Outcome {
        val token = SecureStore(ctx).token ?: return Outcome.STOP
        val api = Api(token)
        val prefs = Prefs(ctx)
        val queue = Payloads.decodeCaptures(prefs.captureQueue)
        for (c in queue) {
            val res = runCatching { api.post("/api/captures", Payloads.captureBody(c)) }
                .getOrElse { return Outcome.RETRY }
            when {
                res.ok -> {
                    prefs.syncAuthError = null
                    removeCapture(ctx, c.clientId)
                    Payloads.focus(res.body)?.let { saveFocus(ctx, it) }
                }
                res.code == 400 -> removeCapture(ctx, c.clientId)
                res.code == 401 -> {
                    prefs.syncAuthError = "Connection expired. Reconnect in Memento → Settings."
                    return Outcome.STOP
                }
                else -> return Outcome.RETRY
            }
        }
        return Outcome.DONE
    }

    private fun removeCapture(ctx: Context, clientId: String) {
        synchronized(lock) {
            val prefs = Prefs(ctx)
            val remaining = Payloads.decodeCaptures(prefs.captureQueue)
                .filter { it.clientId != clientId }
            prefs.captureQueue = Payloads.encodeCaptures(remaining)
        }
    }

    fun flushMessages(ctx: Context): Outcome {
        val token = SecureStore(ctx).token ?: return Outcome.STOP
        val api = Api(token)
        val prefs = Prefs(ctx)
        val batch = Payloads.decodeMessages(prefs.messageQueue).take(20)
        if (batch.isEmpty()) return Outcome.DONE

        val res = runCatching { api.post("/api/ingest/messages", Payloads.messagesBody(batch)) }
            .getOrElse { return Outcome.RETRY }

        return when {
            res.ok -> {
                prefs.syncAuthError = null
                val done = Payloads.doneIds(res.body)
                removeMessages(ctx, done)
                Payloads.focus(res.body)?.let { saveFocus(ctx, it) }
                // Post 1-tap approval notifications for any AI-extracted tasks
                Payloads.extractedSuggestions(res.body).forEach { suggestion ->
                    Notifications.showSuggestionNotification(ctx, suggestion)
                }
                if (done.size < batch.size) Outcome.RETRY else Outcome.DONE
            }
            res.code == 400 -> {
                removeMessages(ctx, batch.map { it.id }.toSet())
                Outcome.RETRY
            }
            res.code == 401 -> {
                prefs.syncAuthError = "Connection expired. Reconnect in Memento → Settings."
                Outcome.STOP
            }
            res.code == 403 -> {
                synchronized(lock) { prefs.messageQueue = "[]" }
                prefs.messagesOn = false
                prefs.syncAuthError = "Message reading was turned off on the server."
                Outcome.STOP
            }
            else -> Outcome.RETRY
        }
    }

    private fun removeMessages(ctx: Context, ids: Set<String>) {
        synchronized(lock) {
            val prefs = Prefs(ctx)
            val remaining = Payloads.decodeMessages(prefs.messageQueue)
                .filter { it.id !in ids }
            prefs.messageQueue = Payloads.encodeMessages(remaining)
        }
    }

    /**
     * Inline widget action ("complete" or "skip") so ADHD users can check off or cycle
     * the top Today task directly from the home screen without opening the TWA.
     */
    suspend fun performFocusAction(ctx: Context, action: String): Outcome {
        val token = SecureStore(ctx).token ?: return Outcome.STOP
        val prefs = Prefs(ctx)
        val currentFocusId = prefs.focusId
        val currentFocusTitle = prefs.focusTitle
        val payload = JSONObject().apply {
            put("action", action) // "complete" | "skip"
            if (!currentFocusId.isNullOrBlank()) put("focusId", currentFocusId)
            if (!currentFocusTitle.isNullOrBlank()) put("focusTitle", currentFocusTitle)
        }.toString()

        val res = runCatching { Api(token).post("/api/android/focus/action", payload) }
            .getOrElse { return Outcome.RETRY }

        if (res.ok) {
            Payloads.focus(res.body)?.let { saveFocus(ctx, it) }
            MementoWidget().updateAll(ctx)
            return Outcome.DONE
        }
        return if (res.code == 401) Outcome.STOP else Outcome.RETRY
    }

    /**
     * 1-tap decision on an AI-extracted suggestion notification ("today" | "inbox" | "dismiss").
     */
    fun decideSuggestion(ctx: Context, suggestionId: String, decision: String): Outcome {
        val token = SecureStore(ctx).token ?: return Outcome.STOP
        val payload = JSONObject().apply {
            put("suggestionId", suggestionId)
            put("decision", decision)
        }.toString()
        val res = runCatching { Api(token).post("/api/android/suggestions/decide", payload) }
            .getOrElse { return Outcome.RETRY }
        if (res.ok) {
            Payloads.focus(res.body)?.let { saveFocus(ctx, it) }
            return Outcome.DONE
        }
        return if (res.code in listOf(400, 401, 404)) Outcome.STOP else Outcome.RETRY
    }

    suspend fun refreshFocus(ctx: Context): Outcome {
        val token = SecureStore(ctx).token ?: return Outcome.STOP
        val res = runCatching { Api(token).get("/api/android/focus") }
            .getOrElse { return Outcome.RETRY }
        if (!res.ok) {
            if (res.code == 401) {
                Prefs(ctx).syncAuthError = "Connection expired. Reconnect in Memento → Settings."
                MementoWidget().updateAll(ctx)
                return Outcome.STOP
            }
            return Outcome.RETRY
        }
        Prefs(ctx).syncAuthError = null
        Payloads.focus(res.body)?.let { saveFocus(ctx, it) }
        MementoWidget().updateAll(ctx)
        return Outcome.DONE
    }

    suspend fun refreshFocusIfUseful(ctx: Context): Outcome {
        val prefs = Prefs(ctx)
        if (System.currentTimeMillis() - prefs.focusAt < FOCUS_MAX_AGE_MS) {
            return Outcome.DONE
        }
        // Fixed: use device's local timezone rather than hardcoded America/Vancouver
        val hour = LocalTime.now(ZoneId.systemDefault()).hour
        if (hour !in 6..22) return Outcome.DONE

        val power = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (power != null && !power.isInteractive) return Outcome.DONE

        val ids = GlanceAppWidgetManager(ctx).getGlanceIds(MementoWidget::class.java)
        if (ids.isEmpty()) return Outcome.DONE

        return refreshFocus(ctx)
    }

    fun saveFocus(ctx: Context, f: Payloads.Focus) {
        val prefs = Prefs(ctx)
        prefs.focusTitle = f.title
        prefs.focusId = f.id
        prefs.focusCount = f.count
        prefs.focusAt = System.currentTimeMillis()
    }
}
