package io.github.mvanhalteren23.memento.messages

import java.util.LinkedHashSet

object MessageRules {
    const val ZEPP_PKG = "com.huami.watch.hmwatchmanager"
    const val ZEPP_LIFE_PKG = "com.xiaomi.hm.health"

    val ALLOWED_APPS: Map<String, String> = mapOf(
        "com.whatsapp" to "whatsapp",
        "com.whatsapp.w4b" to "whatsapp_business",
        "com.google.android.apps.messaging" to "google_messages",
        "org.telegram.messenger" to "telegram",
        "org.thoughtcrime.securesms" to "signal",
        "com.instagram.android" to "instagram",
        "com.facebook.orca" to "messenger",
        ZEPP_PKG to "amazfit_zepp",
        ZEPP_LIFE_PKG to "amazfit_zepp_life"
    )

    private val ZEPP_IGNORE_PHRASES = listOf(
        "connected",
        "disconnected",
        "syncing",
        "battery",
        "updating",
        "step goal",
        "standing",
        "PAI",
        "sleep",
        "readiness",
        "workout completed"
    )

    private val DIRECT_CAPTURE_PREFIXES = listOf(
        "#memento",
        "memento:",
        "todo:",
        "task:",
        "capture:",
        "idea:"
    )

    fun isAllowedApp(pkg: String?): Boolean =
        pkg != null && ALLOWED_APPS.containsKey(pkg)

    fun appLabel(pkg: String): String =
        ALLOWED_APPS[pkg] ?: pkg

    /**
     * Path 1: Detects if a notification is an Amazfit Balance Zepp Flow reminder/to-do/schedule
     * or a direct voice reply prefixed with #memento / memento: / todo: / idea:.
     */
    fun extractZeppOrDirectCapture(
        pkg: String,
        title: String,
        text: String
    ): String? {
        val cleanText = text.trim()
        val cleanTitle = title.trim()
        if (cleanText.isEmpty()) return null

        // Check explicit prefix from any messaging app or Zepp Flow reply (e.g., "memento: buy 3/4 plywood")
        val lowerText = cleanText.lowercase()
        for (prefix in DIRECT_CAPTURE_PREFIXES) {
            if (lowerText.startsWith(prefix)) {
                val stripped = cleanText.substring(prefix.length).trim().trimStart('-', ':').trim()
                if (stripped.isNotEmpty()) return stripped
            }
        }

        // Check Zepp companion app notifications (Zepp Flow Reminders, Schedule, To-Do)
        if (pkg == ZEPP_PKG || pkg == ZEPP_LIFE_PKG) {
            val combinedLower = "$cleanTitle $cleanText".lowercase()
            if (ZEPP_IGNORE_PHRASES.any { combinedLower.contains(it) }) {
                return null
            }
            // If Zepp posts a Reminder, To-Do, Alarm note, or Schedule card from Zepp Flow
            return if (
                cleanTitle.equals("Reminder", ignoreCase = true) ||
                cleanTitle.equals("To-Do", ignoreCase = true) ||
                cleanTitle.equals("To do", ignoreCase = true) ||
                cleanTitle.equals("Schedule", ignoreCase = true) ||
                cleanTitle.equals("Zepp Flow", ignoreCase = true) ||
                cleanTitle.equals("Zepp", ignoreCase = true) ||
                cleanTitle.isEmpty()
            ) {
                cleanText
            } else {
                "$cleanTitle: $cleanText"
            }
        }

        return null
    }

    class RecentIds(private val maxEntries: Int = 500) {
        private val set = LinkedHashSet<String>()

        @Synchronized
        fun addIfNew(id: String): Boolean {
            if (set.contains(id)) return false
            if (set.size >= maxEntries) {
                val first = set.iterator().next()
                set.remove(first)
            }
            set.add(id)
            return true
        }
    }
}
