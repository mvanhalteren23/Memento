package io.github.mvanhalteren23.memento

import android.content.Context
import android.os.PowerManager
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.updateAll
import io.github.mvanhalteren23.memento.messages.MessageRules
import io.github.mvanhalteren23.memento.widget.MementoWidget
import java.time.LocalTime
import java.time.ZoneId

/**
 * Sending queued captures and messages, and refreshing the widget. Every call here wakes the
 * server's database, so they are batched and the widget piggybacks on calls made anyway.
 */
object Sync {
    enum class Outcome { DONE, RETRY, STOP }

    private val lock = Any()

    fun queueCapture(ctx: Context, c: Payloads.PendingCapture) = synchronized(lock) {
        val prefs = Prefs(ctx)
        val list = Payloads.decodeCaptures(prefs.captureQueue).filter { it.clientId != c.clientId } + c
        prefs.captureQueue = Payloads.encodeCaptures(list)
    }

    fun queueMessages(ctx: Context, msgs: List<MessageRules.Outgoing>) = synchronized(lock) {
        val prefs = Prefs(ctx)
        val existing = Payloads.decodeMessages(prefs.messageQueue)
        val ids = existing.map { it.id }.toSet()
        prefs.messageQueue = Payloads.encodeMessages(existing + msgs.filter { it.id !in ids })
    }

    fun pendingCaptures(ctx: Context): Int = Payloads.decodeCaptures(Prefs(ctx).captureQueue).size

    /** Send every queued capture through the normal capture pipeline (/api/captures). */
    fun flushCaptures(ctx: Context): Outcome {
        val token = SecureStore(ctx).token() ?: return Outcome.STOP
        val api = Api(token)
        for (c in Payloads.decodeCaptures(Prefs(ctx).captureQueue)) {
            val res = try {
                api.post("/api/captures", Payloads.captureBody(c))
            } catch (e: Exception) {
                return Outcome.RETRY
            }
            when {
                res.ok || res.code == 400 -> {
                    if (res.code == 400) keepRejected(ctx, c) // retrying won't help, but it's never thrown away
                    removeCapture(ctx, c.clientId)
                    Payloads.focus(res.body)?.let { saveFocus(ctx, it) }
                }
                res.code == 401 -> return Outcome.STOP // unlinked or revoked: keep it until linked again
                else -> return Outcome.RETRY
            }
        }
        return Outcome.DONE
    }

    private fun keepRejected(ctx: Context, c: Payloads.PendingCapture) = synchronized(lock) {
        val prefs = Prefs(ctx)
        prefs.rejectedCaptures = Payloads.encodeCaptures((Payloads.decodeCaptures(prefs.rejectedCaptures).filter { it.clientId != c.clientId } + c).takeLast(20))
    }

    fun queueReport(ctx: Context, r: Payloads.Report) = synchronized(lock) {
        val prefs = Prefs(ctx)
        prefs.reportQueue = Payloads.encodeReports(Payloads.decodeReports(prefs.reportQueue) + r)
    }

    /** Send queued "done" and "place fired" posts, oldest first. Refused ones are dropped (the item is gone). */
    fun flushReports(ctx: Context): Outcome {
        val token = SecureStore(ctx).token() ?: return Outcome.STOP
        val api = Api(token)
        for (r in Payloads.decodeReports(Prefs(ctx).reportQueue)) {
            val res = try {
                api.post(r.path, r.body)
            } catch (e: Exception) {
                return Outcome.RETRY
            }
            if (res.code == 401) return Outcome.STOP
            if (!res.ok && res.code !in listOf(400, 404, 409)) return Outcome.RETRY
            synchronized(lock) {
                val prefs = Prefs(ctx)
                prefs.reportQueue = Payloads.encodeReports(Payloads.decodeReports(prefs.reportQueue) - r)
            }
        }
        return Outcome.DONE
    }

    /** Fetch the places with open reminders and have Android watch them. */
    fun syncPlaces(ctx: Context): Outcome {
        if (!Prefs(ctx).placesOn) return Outcome.DONE
        // A "Done" still waiting to be sent would come straight back in the list: send it first.
        flushReports(ctx).let { if (it != Outcome.DONE) return it }
        val token = SecureStore(ctx).token() ?: return Outcome.STOP
        val res = try {
            Api(token).get("/api/android/places")
        } catch (e: Exception) {
            return Outcome.RETRY
        }
        if (!res.ok) return if (res.code == 401) Outcome.STOP else Outcome.RETRY
        val places = Places.parse(res.body) ?: return Outcome.DONE
        Prefs(ctx).places = Places.encode(places)
        Geofences.register(ctx)
        return Outcome.DONE
    }

    /** Names can change in Settings on the web (Naomi's contact name): pick that up. */
    fun refreshMe(ctx: Context): Outcome {
        val token = SecureStore(ctx).token() ?: return Outcome.STOP
        val res = try {
            Api(token).get("/api/android/me")
        } catch (e: Exception) {
            return Outcome.RETRY
        }
        if (!res.ok) return if (res.code == 401) Outcome.STOP else Outcome.RETRY
        val me = Payloads.me(res.body) ?: return Outcome.DONE
        val prefs = Prefs(ctx)
        prefs.linkedName = me.name
        prefs.role = me.role
        prefs.partnerNames = me.partnerNames
        return Outcome.DONE
    }

    private fun removeCapture(ctx: Context, clientId: String) = synchronized(lock) {
        val prefs = Prefs(ctx)
        prefs.captureQueue = Payloads.encodeCaptures(Payloads.decodeCaptures(prefs.captureQueue).filter { it.clientId != clientId })
    }

    /** Send queued messages in batches of 20. Only ids the server says are done leave the queue. */
    fun flushMessages(ctx: Context): Outcome {
        val token = SecureStore(ctx).token() ?: return Outcome.STOP
        val api = Api(token)
        while (true) {
            val batch = Payloads.decodeMessages(Prefs(ctx).messageQueue).take(20)
            if (batch.isEmpty()) return Outcome.DONE
            val res = try {
                api.post("/api/ingest/messages", Payloads.messagesBody(batch))
            } catch (e: Exception) {
                Prefs(ctx).noteUpload(0, "no connection, will try again")
                return Outcome.RETRY
            }
            when {
                res.ok -> {
                    val done = Payloads.doneIds(res.body)
                    removeMessages(ctx, done)
                    Prefs(ctx).noteUpload(done.size, "sent")
                    Payloads.focus(res.body)?.let { saveFocus(ctx, it) }
                    if (done.size < batch.size) return Outcome.RETRY // some need another try later
                }
                res.code == 400 -> {
                    removeMessages(ctx, batch.map { it.id }.toSet())
                    Prefs(ctx).noteUpload(0, "refused by Memento")
                }
                res.code == 401 || res.code == 403 -> {
                    // Revoked, or not the owner's phone: drop the queue and stop reading.
                    synchronized(lock) { Prefs(ctx).messageQueue = "[]" }
                    if (res.code == 403) Prefs(ctx).messagesOn = false
                    Prefs(ctx).noteUpload(0, "this phone is no longer connected")
                    return Outcome.STOP
                }
                else -> {
                    Prefs(ctx).noteUpload(0, "Memento was busy (${res.code}), will try again")
                    return Outcome.RETRY
                }
            }
        }
    }

    private fun removeMessages(ctx: Context, ids: Set<String>) = synchronized(lock) {
        val prefs = Prefs(ctx)
        prefs.messageQueue = Payloads.encodeMessages(Payloads.decodeMessages(prefs.messageQueue).filter { it.id !in ids })
    }

    /**
     * Background widget refresh. Skipped unless a widget is on the home screen, the screen is on,
     * it's daytime, and nothing refreshed it in the last 30 minutes (captures and message uploads
     * refresh it for free).
     */
    suspend fun refreshFocusIfUseful(ctx: Context): Outcome {
        val prefs = Prefs(ctx)
        if (System.currentTimeMillis() - prefs.focusAt < FOCUS_MAX_AGE_MS) return Outcome.DONE
        val hour = LocalTime.now(ZoneId.of("America/Vancouver")).hour
        if (hour < 6 || hour >= 22) return Outcome.DONE
        val power = ctx.getSystemService(PowerManager::class.java)
        if (power != null && !power.isInteractive) return Outcome.DONE
        if (GlanceAppWidgetManager(ctx).getGlanceIds(MementoWidget::class.java).isEmpty()) return Outcome.DONE
        return refreshFocus(ctx)
    }

    suspend fun refreshFocus(ctx: Context): Outcome {
        val token = SecureStore(ctx).token() ?: return Outcome.STOP
        val res = try {
            Api(token).get("/api/android/focus")
        } catch (e: Exception) {
            return Outcome.RETRY
        }
        if (!res.ok) return if (res.code == 401) Outcome.STOP else Outcome.RETRY
        Payloads.focus(res.body)?.let { saveFocus(ctx, it) }
        MementoWidget().updateAll(ctx)
        return Outcome.DONE
    }

    fun saveFocus(ctx: Context, f: Payloads.Focus) {
        val prefs = Prefs(ctx)
        prefs.focusTitle = f.title
        prefs.focusCount = f.count
        prefs.focusAt = System.currentTimeMillis()
    }

    const val FOCUS_MAX_AGE_MS = 30 * 60_000L
}
