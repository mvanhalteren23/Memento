package io.github.mvanhalteren23.memento

import io.github.mvanhalteren23.memento.messages.MessageRules
import io.github.mvanhalteren23.memento.messages.MessageRules.ChatNotification
import io.github.mvanhalteren23.memento.messages.MessageRules.Drop
import io.github.mvanhalteren23.memento.messages.MessageRules.Line
import io.github.mvanhalteren23.memento.messages.RecentIds
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MessageRulesTest {
    private val t0 = 1_765_000_000_000L
    private val all = setOf("messages", "whatsapp", "whatsapp_business")

    private fun chat(
        vararg lines: Line,
        pkg: String = MessageRules.PKG_WHATSAPP,
        title: String? = null,
        group: Boolean = false,
        summary: Boolean = false,
        shortcut: String? = "chat-dave",
    ) = ChatNotification(pkg, summary, group, title, shortcut, "Matt", lines.toList())

    private fun from(sender: String, text: String, at: Long = t0 + 1000, self: Boolean = false) = Line(sender, "key-$sender", text, at, self)

    private fun run(n: ChatNotification, seen: Set<String> = emptySet(), apps: Set<String> = all) =
        MessageRules.extract(n, apps, connectedAt = t0) { it in seen }

    // ---- filters ----

    @Test fun keepsAnOrdinaryOneOnOneMessage() {
        val r = run(chat(from("Dave", "Can you send me the walkthrough times for Friday?")))
        assertEquals(1, r.keep.size)
        val m = r.keep[0]
        assertEquals("whatsapp", m.app)
        assertEquals("Dave", m.sender)
        assertEquals("Can you send me the walkthrough times for Friday?", m.text)
        assertTrue(m.conversation.matches(Regex("[a-f0-9]{64}")))
        assertTrue(m.id.matches(Regex("[a-f0-9]{48}")))
    }

    @Test fun skipsGroupChatsAlways() {
        assertEquals(listOf(Drop.Group), run(chat(from("Dave", "hi all"), group = true)).dropped)
        // A title that isn't the sender = a named group, even if the app didn't flag it.
        assertEquals(listOf(Drop.Group), run(chat(from("Dave", "who's in?"), title = "Soccer dads")).dropped)
        // Several different people in one notification.
        assertEquals(listOf(Drop.Group), run(chat(from("Dave", "a"), from("Sue", "b"))).dropped)
        // The other person's name as the title is still one-on-one.
        assertEquals(1, run(chat(from("Dave", "Lunch Thursday?"), title = "Dave")).keep.size)
    }

    @Test fun skipsMattsOwnMessagesAndSummaries() {
        val r = run(chat(from("Dave", "Can you call me?"), Line(null, null, "Sure, at 3", t0 + 2000, true), from("Matt", "on it", t0 + 3000)))
        assertEquals(listOf("Can you call me?"), r.keep.map { it.text })
        assertEquals(listOf(Drop.Self, Drop.Self), r.dropped)
        assertEquals(listOf(Drop.GroupSummary), run(chat(from("Dave", "x"), summary = true)).dropped)
    }

    @Test fun onlyMessagesAfterTheListenerConnected() {
        val r = run(chat(from("Dave", "old one", at = t0 - 60_000), from("Dave", "new one", at = t0 + 60_000)))
        assertEquals(listOf("new one"), r.keep.map { it.text })
        assertEquals(listOf(Drop.Old), r.dropped)
    }

    @Test fun dropsVerificationCodes() {
        for (t in listOf(
            "Your Google verification code is G-482913",
            "123456 is your WhatsApp code. Don't share it.",
            "Use 4821 as your login code for Uber",
            "Your one-time passcode: 093 114",
            "OTP 77812 for your purchase",
        )) assertTrue(t, MessageRules.isVerificationCode(t))
        for (t in listOf("Can we meet at 1030 tomorrow?", "The house is 38030 7th Ave", "Call me back please")) assertFalse(t, MessageRules.isVerificationCode(t))
        assertEquals(listOf(Drop.Code), run(chat(from("Dave", "Your login code is 448812"))).dropped)
    }

    @Test fun dropsBankAnd2faAlerts() {
        assertTrue(MessageRules.isBankOr2fa("RBC Royal Bank", "Hi Matt"))
        assertTrue(MessageRules.isBankOr2fa("Info", "A purchase of $54.20 was made on your card ending in 4421"))
        assertTrue(MessageRules.isBankOr2fa("Google", "New sign-in on Pixel 10 Pro. Was this you?"))
        assertTrue(MessageRules.isBankOr2fa("x", "Interac e-Transfer: you received $40.00"))
        assertFalse(MessageRules.isBankOr2fa("Dave", "Can you swing by the bank on the way?"))
        assertFalse(MessageRules.isBankOr2fa("Sonia", "The deposit for the venue is due Friday"))
    }

    @Test fun dropsShortCodeSenders() {
        assertTrue(MessageRules.isShortCode("32665"))
        assertTrue(MessageRules.isShortCode("+1 727 27"))
        assertTrue(MessageRules.isShortCode("888-222"))
        assertFalse(MessageRules.isShortCode("+1 604-555-0134")) // an unsaved person
        assertFalse(MessageRules.isShortCode("Dave"))
        assertEquals(listOf(Drop.ShortCode), run(chat(from("72727", "Reply STOP to unsubscribe"), pkg = MessageRules.PKG_MESSAGES)).dropped)
    }

    @Test fun dropsMediaPlaceholders() {
        for (t in listOf("📷 Photo", "Photo", "🎤 Voice message", "This message was deleted", "Sticker", "3 new messages")) assertTrue(t, MessageRules.isMediaPlaceholder(t))
        assertFalse(MessageRules.isMediaPlaceholder("Photo of the leak is in the group, can you call the plumber?"))
    }

    @Test fun respectsTheAppSwitches() {
        assertEquals(listOf(Drop.AppOff), run(chat(from("Dave", "hi")), apps = setOf("messages")).dropped)
        assertEquals(1, run(chat(from("Dave", "hi"), pkg = MessageRules.PKG_WHATSAPP_BUSINESS), apps = setOf("whatsapp_business")).keep.size)
        assertEquals(listOf(Drop.NotAChatApp), run(chat(from("Dave", "hi"), pkg = "com.slack")).dropped)
        assertEquals(listOf(Drop.AppOff), run(chat(from("Dave", "hi")), apps = emptySet()).dropped)
    }

    // ---- dedupe ----

    @Test fun repostedNotificationsAreDeduped() {
        val first = run(chat(from("Dave", "Can you call me?")))
        val seen = first.keep.map { it.id }.toSet()
        // WhatsApp reposts the whole history when the next message arrives.
        val second = run(chat(from("Dave", "Can you call me?"), from("Dave", "Before 5 if you can", t0 + 5000)), seen)
        assertEquals(listOf("Before 5 if you can"), second.keep.map { it.text })
        assertEquals(listOf(Drop.Seen), second.dropped)
    }

    @Test fun sameTextTwiceInOneNotificationIsKeptOnceUnlessTimesDiffer() {
        val r = run(chat(from("Dave", "ok?", t0 + 1000), from("Dave", "ok?", t0 + 1000), from("Dave", "ok?", t0 + 9000)))
        assertEquals(2, r.keep.size)
    }

    @Test fun idsAreStableAndConversationKeysHideNames() {
        val a = MessageRules.messageId("whatsapp", "c", "Dave", 1, "hi")
        assertEquals(a, MessageRules.messageId("whatsapp", "c", "Dave", 1, "hi"))
        assertTrue(a != MessageRules.messageId("whatsapp", "c", "Dave", 2, "hi"))
        val conv = MessageRules.conversationKey("messages", "+16045550134")
        assertFalse(conv.contains("604"))
        assertEquals(conv, MessageRules.conversationKey("messages", "+1 604 555 0134".replace(" ", "")))
    }

    @Test fun recentIdsIsABoundedLru() {
        val r = RecentIds(capacity = 3)
        listOf("a", "b", "c").forEach(r::add)
        r.add("a") // refresh a
        r.add("d") // evicts b, the oldest
        assertFalse("b" in r)
        assertTrue("a" in r && "c" in r && "d" in r)
        val back = RecentIds(capacity = 3, initial = r.serialize())
        assertEquals(3, back.size())
        assertTrue("d" in back)
    }

    @Test fun naomiMatchingForTheFasterUpload() {
        assertTrue(MessageRules.isPartner("Naomi ❤️", setOf("Naomi")))
        assertFalse(MessageRules.isPartner("Naomi Smith", setOf("Naomi")))
        assertFalse(MessageRules.isPartner("Dave", emptySet()))
    }
}
