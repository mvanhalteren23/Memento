package io.github.mvanhalteren23.memento.messages

import android.app.Notification
import android.content.ComponentName
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import io.github.mvanhalteren23.memento.Payloads
import io.github.mvanhalteren23.memento.Prefs
import io.github.mvanhalteren23.memento.Sync
import io.github.mvanhalteren23.memento.Work

/**
 * Reads Google Messages and WhatsApp (incl. Business) notifications on Matt's own phone, with his
 * explicit permission (Settings → Notification access), and only while "Read messages" is on.
 *
 * Only one-on-one chats; group chats and his own messages are always skipped. Verification codes,
 * bank / 2FA alerts and short-code senders are dropped here, before anything leaves the phone.
 * Only messages received after reading was turned on are handled, each once.
 */
class MessageListener : NotificationListenerService() {
    override fun onListenerConnected() {
        // Android disconnects listeners now and then (app updates, low memory). Messages that arrived
        // meanwhile are still in the notification shade: read those too, at most a day back and never
        // from before message reading was turned on. Already handled ones are skipped by their id.
        val prefs = Prefs(this)
        val now = System.currentTimeMillis()
        val since = prefs.listenerConnectedAt
        prefs.listenerConnectedAt = if (since > now) now else maxOf(since, now - GAP_MS)
        if (since <= now) runCatching { activeNotifications?.forEach(::readChat) }
    }

    override fun onListenerDisconnected() {
        runCatching { requestRebind(ComponentName(this, MessageListener::class.java)) }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return
        if (!readWatch(sbn)) readChat(sbn)
    }

    /** "todo: …" from the watch, through Zepp. Zepp's other notifications are left alone. */
    private fun readWatch(sbn: StatusBarNotification): Boolean {
        if (sbn.packageName !in WatchRules.PACKAGES || !Prefs(this).watchOn) return false
        val extras = sbn.notification?.extras ?: return false
        val body = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString()
        val text = WatchRules.capture(sbn.packageName, extras.getCharSequence(Notification.EXTRA_TITLE)?.toString(), body) ?: return false
        // The id comes from the notification, so a repost can't add it twice.
        val id = "zepp-" + MessageRules.sha256("${sbn.key}|${sbn.postTime}|$text").take(40)
        Sync.queueCapture(this, Payloads.PendingCapture(id, text, "watch", System.currentTimeMillis()))
        Work.flushCaptures(this)
        runCatching { cancelNotification(sbn.key) }
        return true
    }

    private fun readChat(sbn: StatusBarNotification) {
        if (sbn.packageName !in MessageRules.APPS) return
        val prefs = Prefs(this)
        val enabled = prefs.enabledApps()
        if (enabled.isEmpty()) return
        val chat = parse(sbn) ?: return

        val recent = RecentIds(initial = prefs.recentIds)
        val result = MessageRules.extract(chat, enabled, prefs.listenerConnectedAt) { it in recent }
        result.dropped.lastOrNull { it.worthShowing }?.let { prefs.noteSkipped(it.reason) }
        if (result.keep.isEmpty()) return
        prefs.noteFound(result.keep.last().app, result.keep.size)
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

    private companion object {
        const val GAP_MS = 24 * 60 * 60_000L
    }
}
