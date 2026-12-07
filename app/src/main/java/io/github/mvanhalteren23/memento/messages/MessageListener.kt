package io.github.mvanhalteren23.memento.messages

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import io.github.mvanhalteren23.memento.CrashReport
import io.github.mvanhalteren23.memento.Payloads
import io.github.mvanhalteren23.memento.Prefs
import io.github.mvanhalteren23.memento.SecureStore
import io.github.mvanhalteren23.memento.Sync
import io.github.mvanhalteren23.memento.Work
import java.security.MessageDigest

class MessageListener : NotificationListenerService() {

    private val recentIds = MessageRules.RecentIds(500)

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        try {
            val pkg = sbn.packageName ?: return
            if (!MessageRules.isAllowedApp(pkg)) return
            if (!SecureStore.hasToken(this)) return

            val notification = sbn.notification ?: return
            val extras = notification.extras ?: return

            val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: ""
            val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim()
            val stdText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim()
            val text = (bigText?.takeIf { it.isNotEmpty() } ?: stdText ?: "").trim()

            if (text.isEmpty()) return

            // Path 1: Check if this is an Amazfit Balance Zepp Flow voice reminder or #memento command
            if (Prefs.isZeppFlowCaptureEnabled(this)) {
                val directCaptureText = MessageRules.extractZeppOrDirectCapture(pkg, title, text)
                if (directCaptureText != null) {
                    val dedupId = sha256("zepp|$pkg|$title|$directCaptureText|${sbn.postTime / 60000}")
                    if (!recentIds.addIfNew(dedupId)) return

                    val payload = Payloads.capture(
                        text = directCaptureText,
                        source = "amazfit_zepp_flow",
                        autoSplit = true,
                        voiceDurationSec = 0
                    )
                    Sync.enqueueCapture(this, payload)
                    Work.scheduleFlush(this, 0L)

                    // Optional: Auto-dismiss the Zepp reminder notification so it doesn't clutter the shade
                    if ((pkg == MessageRules.ZEPP_PKG || pkg == MessageRules.ZEPP_LIFE_PKG) &&
                        Prefs.isZeppAutoDismissEnabled(this) &&
                        (notification.flags and Notification.FLAG_ONGOING_EVENT) == 0
                    ) {
                        cancelNotification(sbn.key)
                    }
                    return
                }
            }

            // Standard messaging ingestion (only if message sync is enabled and not a purely internal Zepp notification)
            if (pkg == MessageRules.ZEPP_PKG || pkg == MessageRules.ZEPP_LIFE_PKG) return
            if (!Prefs.isMessagesEnabled(this)) return
            if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

            val conversation = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim()
                ?: title
            val sender = title.ifEmpty { "Unknown" }
            val timestamp = if (sbn.postTime > 0) sbn.postTime else System.currentTimeMillis()
            val msgId = sha256("$pkg|$conversation|$sender|$text|${timestamp / 60000}")

            if (!recentIds.addIfNew(msgId)) return

            val msgObj = Payloads.messageItem(
                id = msgId,
                app = MessageRules.appLabel(pkg),
                conversation = conversation,
                sender = sender,
                text = text,
                timestamp = timestamp
            )
            Sync.enqueueMessage(this, msgObj)
            Work.scheduleFlush(this, Work.SOON_MIN)
        } catch (t: Throwable) {
            CrashReport.record(this, "MessageListener.onNotificationPosted", t)
        }
    }

    private fun sha256(input: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }.take(32)
    }
}
