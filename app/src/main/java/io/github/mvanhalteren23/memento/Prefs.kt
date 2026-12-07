package io.github.mvanhalteren23.memento

import android.content.Context
import io.github.mvanhalteren23.memento.messages.MessageRules

class Prefs(context: Context) {
    private val p = context.applicationContext.getSharedPreferences("memento", Context.MODE_PRIVATE)

    var linkedName: String?
        get() = p.getString("linked_name", null)
        set(v) = p.edit().putString("linked_name", v).apply()

    var role: String?
        get() = p.getString("role", null)
        set(v) = p.edit().putString("role", v).apply()

    val canReadMessages: Boolean
        get() = role == "owner"

    var partnerNames: Set<String>
        get() = p.getStringSet("partner_names", emptySet()) ?: emptySet()
        set(v) = p.edit().putStringSet("partner_names", v).apply()

    var introSeen: Boolean
        get() = p.getBoolean("intro_seen", false)
        set(v) = p.edit().putBoolean("intro_seen", v).apply()

    var messagesOn: Boolean
        get() = p.getBoolean("messages_on", false)
        set(v) = p.edit().putBoolean("messages_on", v).apply()

    /**
     * Voice capture behavior:
     * When true (default), speech populates the input field with a 3-second cancellable
     * auto-save countdown so ADHD users can fix a word or append more speech.
     * When false, speech saves and closes immediately.
     */
    var voiceReviewWindowOn: Boolean
        get() = p.getBoolean("voice_review_window_on", true)
        set(v) = p.edit().putBoolean("voice_review_window_on", v).apply()

    /**
     * Optional persistent silent notification in the notification shade with [Speak] and [Type]
     * buttons for 1-swipe capture from the lock screen or any app.
     */
    var persistentCaptureBarOn: Boolean
        get() = p.getBoolean("persistent_capture_bar_on", false)
        set(v) = p.edit().putBoolean("persistent_capture_bar_on", v).apply()

    /**
     * Tracks server auth/permission errors (HTTP 401/403) so the UI and widget alert the user
     * instead of failing silently.
     */
    var syncAuthError: String?
        get() = p.getString("sync_auth_error", null)
        set(v) = p.edit().putString("sync_auth_error", v).apply()

    fun appOn(app: String): Boolean = p.getBoolean("app_$app", true)

    fun setAppOn(app: String, enabled: Boolean) {
        p.edit().putBoolean("app_$app", enabled).apply()
    }

    fun enabledApps(): Set<String> {
        if (!messagesOn || !canReadMessages) return emptySet()
        return MessageRules.APPS.values.filter { appOn(it) }.toSet()
    }

    var listenerConnectedAt: Long
        get() = p.getLong("listener_connected_at", 0L)
        set(v) = p.edit().putLong("listener_connected_at", v).apply()

    var recentIds: String
        get() = p.getString("recent_ids", "") ?: ""
        set(v) = p.edit().putString("recent_ids", v).apply()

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

    var focusTitle: String?
        get() = p.getString("focus_title", null)
        set(v) = p.edit().putString("focus_title", v).apply()

    var focusId: String?
        get() = p.getString("focus_id", null)
        set(v) = p.edit().putString("focus_id", v).apply()

    var focusCount: Int
        get() = p.getInt("focus_count", 0)
        set(v) = p.edit().putInt("focus_count", v).apply()

    var focusAt: Long
        get() = p.getLong("focus_at", 0L)
        set(v) = p.edit().putLong("focus_at", v).apply()

    fun clearLink() {
        p.edit()
            .remove("linked_name")
            .remove("role")
            .remove("partner_names")
            .putBoolean("messages_on", false)
            .remove("focus_title")
            .remove("focus_id")
            .remove("focus_count")
            .remove("focus_at")
            .remove("sync_auth_error")
            .apply()
    }

    private const val KEY_ZEPP_FLOW_CAPTURE = "zepp_flow_capture_enabled"
    private const val KEY_ZEPP_AUTO_DISMISS = "zepp_flow_auto_dismiss"

    fun isZeppFlowCaptureEnabled(ctx: Context): Boolean =
        sp(ctx).getBoolean(KEY_ZEPP_FLOW_CAPTURE, true)

    fun setZeppFlowCaptureEnabled(ctx: Context, enabled: Boolean) {
        sp(ctx).edit().putBoolean(KEY_ZEPP_FLOW_CAPTURE, enabled).apply()
    }

    fun isZeppAutoDismissEnabled(ctx: Context): Boolean =
        sp(ctx).getBoolean(KEY_ZEPP_AUTO_DISMISS, true)

    fun setZeppAutoDismissEnabled(ctx: Context, enabled: Boolean) {
        sp(ctx).edit().putBoolean(KEY_ZEPP_AUTO_DISMISS, enabled).apply()
    }
}
