package io.github.mvanhalteren23.memento

import io.github.mvanhalteren23.memento.messages.MessageRules
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PayloadsTest {
    @Test fun captureBodyMatchesTheServer() {
        val o = JSONObject(Payloads.captureBody(Payloads.PendingCapture("id-1", "Call the dentist tomorrow at 10", "voice", 1_765_000_000_000L)))
        assertEquals("id-1", o.getString("clientId"))
        assertEquals("voice", o.getString("source"))
        assertEquals("2025-12-06T05:46:40Z", o.getString("capturedAt"))
        assertEquals("android", o.getJSONObject("context").getString("app"))
    }

    @Test fun captureQueueRoundTripsAndDropsJunk() {
        val list = listOf(Payloads.PendingCapture("a", "one", "phone", 1), Payloads.PendingCapture("b", "two\nlines \"quoted\"", "share", 2))
        assertEquals(list, Payloads.decodeCaptures(Payloads.encodeCaptures(list)))
        assertEquals(emptyList<Payloads.PendingCapture>(), Payloads.decodeCaptures("not json"))
        assertEquals(1, Payloads.decodeCaptures("""[{"clientId":"x","text":"t"},{"text":"no id"},7]""").size)
    }

    @Test fun messageQueueRoundTripsAndBodyHasTheServerShape() {
        val m = MessageRules.Outgoing("abcdef0123456789", "whatsapp", "c0ffee".repeat(6), "Dave", "Can you call?", 1_765_000_000_000L)
        assertEquals(listOf(m), Payloads.decodeMessages(Payloads.encodeMessages(listOf(m))))
        val body = JSONObject(Payloads.messagesBody(listOf(m))).getJSONArray("messages").getJSONObject(0)
        assertEquals(setOf("id", "app", "conversation", "sender", "text", "timestamp"), body.keys().asSequence().toSet())
        assertEquals("2025-12-06T05:46:40Z", body.getString("timestamp"))
    }

    @Test fun queuesAreCapped() {
        val many = (1..500).map { Payloads.PendingCapture("id$it", "t", "phone", it.toLong()) }
        val back = Payloads.decodeCaptures(Payloads.encodeCaptures(many))
        assertEquals(Payloads.MAX_QUEUE, back.size)
        assertEquals("id500", back.last().clientId) // newest kept
    }

    @Test fun parsesServerAnswers() {
        assertEquals(setOf("a", "b"), Payloads.doneIds("""{"done":["a","b"],"inbox":1}"""))
        assertEquals(emptySet<String>(), Payloads.doneIds("oops"))
        assertEquals(Payloads.Focus("Call the bank", 3), Payloads.focus("""{"focus":{"id":"x","title":"Call the bank"},"count":3}"""))
        assertEquals(Payloads.Focus(null, 0), Payloads.focus("""{"focus":null,"count":0}"""))
        assertNull(Payloads.focus("""{"id":"c1","created":true}""")) // a browser-style capture answer has no focus
        val me = Payloads.me("""{"name":"Matt","role":"owner","canSendMessages":true,"partnerNames":["Naomi","Wife"]}""")!!
        assertEquals(setOf("Naomi", "Wife"), me.partnerNames)
        assertTrue(me.canSendMessages)
        assertNull(Payloads.me("""{"error":"Bad device token"}"""))
    }

    @Test fun sharedTextMergesSubjectAndText() {
        assertEquals("Great article\nhttps://x.test/a", Payloads.sharedText("Great article", "https://x.test/a"))
        assertEquals("Read this https://x.test/a", Payloads.sharedText("https://x.test/a", "Read this https://x.test/a"))
        assertEquals("", Payloads.sharedText(null, "  "))
    }

    @Test fun linkTokenOnlyFromTheMementoLink() {
        val token = "mdt1_" + "A".repeat(43)
        assertEquals(token, Payloads.linkToken("memento", "link", token))
        assertNull(Payloads.linkToken("https", "link", token))
        assertNull(Payloads.linkToken("memento", "evil", token))
        assertNull(Payloads.linkToken("memento", "link", "mdt1_short"))
        assertNull(Payloads.linkToken("memento", "link", null))
    }
}
