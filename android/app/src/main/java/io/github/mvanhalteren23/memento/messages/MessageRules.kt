package io.github.mvanhalteren23.memento.messages

import java.security.MessageDigest

/**
 * Pure rules for reading chat notifications (no Android types, so they are unit-tested on the JVM).
 *
 * Only one-on-one chats from Google Messages and WhatsApp (incl. Business) are considered.
 * Group chats, Matt's own messages, verification codes, bank / 2FA alerts, short-code senders
 * and media placeholders are dropped here, on the phone, before anything is sent.
 */
object MessageRules {
    const val PKG_MESSAGES = "com.google.android.apps.messaging"
    const val PKG_WHATSAPP = "com.whatsapp"
    const val PKG_WHATSAPP_BUSINESS = "com.whatsapp.w4b"

    /** Android package -> the app name the server expects. */
    val APPS: Map<String, String> = mapOf(
        PKG_MESSAGES to "messages",
        PKG_WHATSAPP to "whatsapp",
        PKG_WHATSAPP_BUSINESS to "whatsapp_business",
    )

    const val MAX_TEXT = 4000

    /** One message line inside a chat notification (from NotificationCompat.MessagingStyle). */
    data class Line(val sender: String?, val senderKey: String?, val text: String?, val timestamp: Long, val isSelf: Boolean)

    /** What the listener pulls out of one posted notification. */
    data class ChatNotification(
        val packageName: String,
        val isGroupSummary: Boolean,
        val isGroupConversation: Boolean,
        val conversationTitle: String?,
        val shortcutId: String?,
        val selfName: String?,
        val lines: List<Line>,
    )

    /** One message ready to send (the server's /api/ingest/messages shape). */
    data class Outgoing(val id: String, val app: String, val conversation: String, val sender: String, val text: String, val timestamp: Long)

    sealed class Drop(val reason: String) {
        object NotAChatApp : Drop("app")
        object AppOff : Drop("app off")
        object GroupSummary : Drop("summary")
        object Group : Drop("group chat")
        object Self : Drop("self")
        object Old : Drop("before listener connected")
        object Empty : Drop("empty")
        object Media : Drop("photo or voice message")
        object Code : Drop("verification code")
        object Bank : Drop("bank or 2fa alert")
        object ShortCode : Drop("short-code sender")
        object Seen : Drop("duplicate")

        /** Reasons that explain "why isn't my text here?" (not reposts, summaries or Matt's own lines). */
        val worthShowing: Boolean get() = this is Group || this is Code || this is Bank || this is ShortCode || this is Media
    }

    data class Result(val keep: List<Outgoing>, val dropped: List<Drop>)

    /**
     * Turn a chat notification into new messages to send. [enabledApps] are the server app names
     * switched on in Settings; [connectedAt] is when the listener connected (older lines are
     * ignored); [seen] says whether a message id was already handled.
     */
    fun extract(n: ChatNotification, enabledApps: Set<String>, connectedAt: Long, seen: (String) -> Boolean): Result {
        val app = APPS[n.packageName] ?: return Result(emptyList(), listOf(Drop.NotAChatApp))
        if (app !in enabledApps) return Result(emptyList(), listOf(Drop.AppOff))
        if (n.isGroupSummary) return Result(emptyList(), listOf(Drop.GroupSummary))
        if (isGroup(n)) return Result(emptyList(), listOf(Drop.Group))

        val keep = mutableListOf<Outgoing>()
        val dropped = mutableListOf<Drop>()
        for (line in n.lines) {
            val drop = dropReason(line, n, connectedAt)
            if (drop != null) {
                dropped += drop
                continue
            }
            val sender = line.sender!!.trim()
            val text = line.text!!.trim().take(MAX_TEXT)
            val conversation = conversationKey(app, n.shortcutId ?: line.senderKey ?: sender)
            val id = messageId(app, conversation, sender, line.timestamp, text)
            if (seen(id) || keep.any { it.id == id }) {
                dropped += Drop.Seen
                continue
            }
            keep += Outgoing(id, app, conversation, sender, text, line.timestamp)
        }
        return Result(keep, dropped)
    }

    /**
     * Group chats: flagged by the app, or a conversation title that isn't the sender's name
     * (one-on-one chats have no title, or the other person's name as the title), or several
     * different people in one notification.
     */
    fun isGroup(n: ChatNotification): Boolean {
        if (n.isGroupConversation) return true
        val self = n.selfName?.let(::normalize)
        val others = n.lines.filter { !it.isSelf && !it.sender.isNullOrBlank() }.map { normalize(it.sender!!) }.filter { it != self }.toSet()
        if (others.size > 1) return true
        val title = n.conversationTitle?.let(::normalize)
        if (!title.isNullOrEmpty() && others.isNotEmpty() && title !in others) return true
        return false
    }

    fun dropReason(line: Line, n: ChatNotification, connectedAt: Long): Drop? {
        if (line.isSelf || line.sender.isNullOrBlank()) return Drop.Self
        if (n.selfName != null && normalize(line.sender) == normalize(n.selfName)) return Drop.Self
        if (line.timestamp < connectedAt) return Drop.Old
        val text = line.text?.trim().orEmpty()
        if (text.isEmpty()) return Drop.Empty
        if (isShortCode(line.sender)) return Drop.ShortCode
        if (isMediaPlaceholder(text)) return Drop.Media
        if (isVerificationCode(text)) return Drop.Code
        if (isBankOr2fa(line.sender, text)) return Drop.Bank
        return null
    }

    /** Short codes ("32665", "+1 7 2 7 2 7") and other number-only senders under 7 digits. */
    fun isShortCode(sender: String): Boolean {
        val s = sender.replace(Regex("[\\s().-]"), "")
        return Regex("^\\+?\\d{3,6}$").matches(s)
    }

    private val CODE_WORDS = Regex(
        "\\b(code|codes|otp|passcode|pass code|verification|verify|one[- ]time|2fa|two[- ]factor|two[- ]step|security code|login|log in|sign[- ]in|pin|authenticat\\w*|confirm(ation)? number)\\b",
        RegexOption.IGNORE_CASE,
    )
    private val CODE_TOKEN = Regex("(?<![\\d$.,])(?:[A-Z]{1,3}-)?\\d{4,8}(?![\\d.,])|\\b\\d{3}[ -]\\d{3}\\b")

    /** "Your Google verification code is G-123456", "123 456 is your login code", "OTP: 0423". */
    fun isVerificationCode(text: String): Boolean = CODE_WORDS.containsMatchIn(text) && CODE_TOKEN.containsMatchIn(text)

    // Alert-style phrases only, so an ordinary "can you go to the bank?" still gets through.
    private val BANK_WORDS = Regex(
        "(card|account) ending( in)? \\d{2,4}|ending in \\d{3,4}|available balance|balance (is|of) \\$|(purchase|transaction|debit|withdrawal|deposit|payment) of \\$|" +
            "interac e-?transfer|e-?transfer (has been|was) (sent|deposited|received)|fraud alert|suspicious (activity|sign[- ]?in|login)|unusual (activity|sign[- ]?in)|" +
            "new sign[- ]?in|approve (this |the )?(sign[- ]?in|login)|was this you\\?|password (reset|has been changed|was changed)|reset your password",
        RegexOption.IGNORE_CASE,
    )
    private val BANK_SENDERS = Regex("\\b(bank|rbc|td|bmo|cibc|scotia\\w*|tangerine|simplii|desjardins|vancity|coast capital|paypal|wise|amex|visa|mastercard|interac)\\b", RegexOption.IGNORE_CASE)

    /** Bank, card and account-security alerts (from the sender's name or the text). */
    fun isBankOr2fa(sender: String, text: String): Boolean = BANK_SENDERS.containsMatchIn(sender) || BANK_WORDS.containsMatchIn(text)

    private val MEDIA = Regex(
        "^(\\p{So}\\s*)?(photo|image|video|gif|sticker|audio|voice message|voice note|document|contact card|location|live location|missed (voice|video) call|this message was deleted|you deleted this message|waiting for this message.*|\\d+ (new )?messages?)$",
        RegexOption.IGNORE_CASE,
    )

    fun isMediaPlaceholder(text: String): Boolean = MEDIA.matches(text.trim())

    fun normalize(s: String): String =
        s.lowercase().replace(Regex("[^\\p{L}\\p{N}\\s]"), " ").replace(Regex("\\s+"), " ").trim()

    /** SHA-256 of the app and chat (never a phone number or name in the clear). */
    fun conversationKey(app: String, chat: String): String = sha256("conv|$app|${normalize(chat)}")

    /** Stable across reposts of the same notification, so the server and the phone can dedupe. */
    fun messageId(app: String, conversation: String, sender: String, timestamp: Long, text: String): String =
        sha256("msg|$app|$conversation|${normalize(sender)}|$timestamp|$text").take(48)

    fun sha256(s: String): String =
        MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

    /** Is this sender Naomi (for the faster upload only; the server decides what goes to the Inbox)? */
    fun isPartner(sender: String, names: Collection<String>): Boolean {
        val s = normalize(sender)
        return s.isNotEmpty() && names.any { normalize(it) == s }
    }
}

/**
 * The last [capacity] message ids, oldest dropped first. Stored as one newline-joined string so it
 * fits in SharedPreferences; ids are hex so they never contain newlines.
 */
class RecentIds(private val capacity: Int = 500, initial: String? = null) {
    private val ids = LinkedHashSet<String>()

    init {
        initial?.split('\n')?.filter { it.isNotBlank() }?.takeLast(capacity)?.forEach { ids += it }
    }

    operator fun contains(id: String): Boolean = id in ids

    fun add(id: String) {
        ids.remove(id)
        ids += id
        while (ids.size > capacity) ids.remove(ids.first())
    }

    fun size(): Int = ids.size

    fun serialize(): String = ids.joinToString("\n")
}
