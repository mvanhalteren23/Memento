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
            .remove("focus_title").remove("focus_count").remove("focus_at").apply()
    }
}
