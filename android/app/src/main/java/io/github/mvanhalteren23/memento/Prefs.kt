package io.github.mvanhalteren23.memento

import android.content.Context
import android.content.SharedPreferences
import io.github.mvanhalteren23.memento.messages.MessageRules

/** Plain app settings (nothing secret: the device token lives in [SecureStore]). */
class Prefs(context: Context) {
    private val p: SharedPreferences = context.applicationContext.getSharedPreferences("memento", Context.MODE_PRIVATE)

    var linkedName: String?
        get() = p.getString("linked_name", null)
        set(v) = p.edit().putString("linked_name", v).apply()

    /** "owner" (Matt) or "partner" (Naomi). Only the owner's phone may read messages. */
    var role: String?
        get() = p.getString("role", null)
        set(v) = p.edit().putString("role", v).apply()

    val canReadMessages: Boolean get() = role == "owner"

    /** Naomi's contact names (from the server) - used only to upload her texts sooner. */
    var partnerNames: Set<String>
        get() = p.getStringSet("partner_names", emptySet()) ?: emptySet()
        set(v) = p.edit().putStringSet("partner_names", v).apply()

    /** Master switch for reading Messages / WhatsApp notifications. Off until Matt turns it on. */
    var messagesOn: Boolean
        get() = p.getBoolean("messages_on", false)
        set(v) = p.edit().putBoolean("messages_on", v).apply()

    fun appOn(app: String): Boolean = p.getBoolean("app_$app", true)
    fun setAppOn(app: String, on: Boolean) = p.edit().putBoolean("app_$app", on).apply()

    /** Server app names that may be read right now ("messages", "whatsapp", "whatsapp_business"). */
    fun enabledApps(): Set<String> =
        if (!messagesOn || !canReadMessages) emptySet() else MessageRules.APPS.values.filter { appOn(it) }.toSet()

    var introSeen: Boolean
        get() = p.getBoolean("intro_seen", false)
        set(v) = p.edit().putBoolean("intro_seen", v).apply()

    /** When the notification listener last connected. Messages from before then are ignored. */
    var listenerConnectedAt: Long
        get() = p.getLong("listener_connected_at", Long.MAX_VALUE)
        set(v) = p.edit().putLong("listener_connected_at", v).apply()

    /** When a person turns message reading on, older messages stay unread by Memento. */
    fun startReadingNow() {
        messagesOn = true
        listenerConnectedAt = System.currentTimeMillis()
    }

    /** "todo: …" from the watch through the Zepp app's notifications. */
    var watchOn: Boolean
        get() = p.getBoolean("watch_on", true)
        set(v) = p.edit().putBoolean("watch_on", v).apply()

    /** Open capture already listening (Android's own voice box, which stops at a pause). Off: the keyboard opens. */
    var autoListen: Boolean
        get() = p.getBoolean("auto_listen", false)
        set(v) = p.edit().putBoolean("auto_listen", v).apply()

    /** Text typed or dictated but not saved yet (tapping outside the box must not lose it). */
    var captureDraft: String?
        get() = p.getString("capture_draft", null)
        set(v) {
            p.edit().putString("capture_draft", v).commit()
        }

    /** Captures the server refused, kept so nothing is lost. */
    var rejectedCaptures: String
        get() = p.getString("rejected_captures", "[]") ?: "[]"
        set(v) {
            p.edit().putString("rejected_captures", v).commit()
        }

    // ---- message reading status (shown in phone settings; never the messages themselves) ----

    data class Stats(val found: Int, val skipped: Int, val sent: Int)

    private fun rollStats() {
        val today = java.time.LocalDate.now().toString()
        if (p.getString("stat_day", null) != today) p.edit().putString("stat_day", today).putInt("stat_found", 0).putInt("stat_skipped", 0).putInt("stat_sent", 0).commit()
    }

    fun stats(): Stats {
        rollStats()
        return Stats(p.getInt("stat_found", 0), p.getInt("stat_skipped", 0), p.getInt("stat_sent", 0))
    }

    fun noteFound(app: String, n: Int) {
        rollStats()
        p.edit().putInt("stat_found", p.getInt("stat_found", 0) + n).putString("last_found_app", app).putLong("last_found_at", System.currentTimeMillis()).apply()
    }

    fun noteSkipped(reason: String) {
        rollStats()
        p.edit().putInt("stat_skipped", p.getInt("stat_skipped", 0) + 1).putString("last_skip", reason).putLong("last_skip_at", System.currentTimeMillis()).apply()
    }

    fun noteUpload(sent: Int, result: String) {
        rollStats()
        p.edit().putInt("stat_sent", p.getInt("stat_sent", 0) + sent).putString("last_upload", result).putLong("last_upload_at", System.currentTimeMillis()).apply()
    }

    val lastFound: Pair<String, Long>? get() = p.getString("last_found_app", null)?.let { it to p.getLong("last_found_at", 0) }
    val lastSkip: Pair<String, Long>? get() = p.getString("last_skip", null)?.let { it to p.getLong("last_skip_at", 0) }
    val lastUpload: Pair<String, Long>? get() = p.getString("last_upload", null)?.let { it to p.getLong("last_upload_at", 0) }

    // ---- place reminders ----

    var placesOn: Boolean
        get() = p.getBoolean("places_on", false)
        set(v) = p.edit().putBoolean("places_on", v).apply()

    /** The server's list, kept so reminders work offline. */
    var places: String
        get() = p.getString("places", "{}") ?: "{}"
        set(v) {
            p.edit().putString("places", v).commit()
        }

    var placesKey: String?
        get() = p.getString("places_key", null)
        set(v) = p.edit().putString("places_key", v).apply()

    var placesError: String?
        get() = p.getString("places_error", null)
        set(v) = p.edit().putString("places_error", v).apply()

    fun placeFiredAt(key: String): Long = p.getLong("place_fired_$key", 0)
    fun setPlaceFiredAt(key: String, at: Long) = p.edit().putLong("place_fired_$key", at).apply()

    var reportQueue: String
        get() = p.getString("report_queue", "[]") ?: "[]"
        set(v) {
            p.edit().putString("report_queue", v).commit()
        }

    /** Last time the phone refreshed names and places because the app was opened. */
    var openedSyncAt: Long
        get() = p.getLong("opened_sync_at", 0)
        set(v) = p.edit().putLong("opened_sync_at", v).apply()

    var recentIds: String
        get() = p.getString("recent_ids", "") ?: ""
        set(v) = p.edit().putString("recent_ids", v).apply()

    var focusTitle: String?
        get() = p.getString("focus_title", null)
        set(v) = p.edit().putString("focus_title", v).apply()

    var focusCount: Int
        get() = p.getInt("focus_count", 0)
        set(v) = p.edit().putInt("focus_count", v).apply()

    var focusAt: Long
        get() = p.getLong("focus_at", 0)
        set(v) = p.edit().putLong("focus_at", v).apply()

    var captureQueue: String
        get() = p.getString("capture_queue", "[]") ?: "[]"
        set(v) {
            p.edit().putString("capture_queue", v).commit()
        }

    var messageQueue: String
        get() = p.getString("message_queue", "[]") ?: "[]"
        set(v) {
            p.edit().putString("message_queue", v).commit()
        }

    fun clearLink() {
        p.edit().remove("linked_name").remove("role").remove("partner_names").putBoolean("messages_on", false)
            .putBoolean("places_on", false).remove("places").putString("report_queue", "[]")
            .remove("focus_title").remove("focus_count").remove("focus_at").apply()
    }
}
