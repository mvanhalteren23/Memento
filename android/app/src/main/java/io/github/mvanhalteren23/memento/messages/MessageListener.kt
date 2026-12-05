package io.github.mvanhalteren23.memento.messages

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import io.github.mvanhalteren23.memento.Prefs
import io.github.mvanhalteren23.memento.Sync
import io.github.mvanhalteren23.memento.Work

/**
 * Reads Google Messages and WhatsApp (incl. Business) notifications on Matt's own phone, with his
 * explicit permission (Settings → Notification access), and only while "Read messages" is on.
 *
 * Only one-on-one chats; group chats and his own messages are always skipped. Verification codes,
 * bank / 2FA alerts and short-code senders are dropped here, before anything leaves the phone.
 * Only messages received after the listener connected are handled, each once.
 */
class MessageListener : NotificationListenerService() {
    override fun onListenerConnected() {
        Prefs(this).listenerConnectedAt = System.currentTimeMillis()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return
        if (sbn.packageName !in MessageRules.APPS) return
        val prefs = Prefs(this)
        val enabled = prefs.enabledApps()
        if (enabled.isEmpty()) return
        val chat = parse(sbn) ?: return

        val recent = RecentIds(initial = prefs.recentIds)
        val result = MessageRules.extract(chat, enabled, prefs.listenerConnectedAt) { it in recent }
        if (result.keep.isEmpty()) return
        result.keep.forEach { recent.add(it.id) }
        prefs.recentIds = recent.serialize()
        Sync.queueMessages(this, result.keep)
        val fromNaomi = result.keep.any { MessageRules.isPartner(it.sender, prefs.partnerNames) }
        Work.flushMessages(this, soon = fromNaomi)
    }

    /** Pull the chat out of a MessagingStyle notification. Anything else is ignored. */
    private fun parse(sbn: StatusBarNotification): MessageRules.ChatNotification? {
        val n = sbn.notification ?: return null
        val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n) ?: return null
        val selfKey = style.user.key
        val lines = style.messages.map { m ->
            val p = m.person
            MessageRules.Line(
                sender = p?.name?.toString(),
                senderKey = p?.key ?: p?.uri,
                text = m.text?.toString(),
                timestamp = if (m.timestamp > 0) m.timestamp else sbn.postTime,
                // In MessagingStyle a message with no person is the phone's own user.
                isSelf = p == null || (selfKey != null && p.key == selfKey),
            )
        }
        return MessageRules.ChatNotification(
            packageName = sbn.packageName,
            isGroupSummary = (n.flags and Notification.FLAG_GROUP_SUMMARY) != 0,
            isGroupConversation = style.isGroupConversation || n.extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false),
            conversationTitle = style.conversationTitle?.toString(),
            shortcutId = n.shortcutId,
            selfName = style.user.name?.toString(),
            lines = lines,
        )
    }
}
