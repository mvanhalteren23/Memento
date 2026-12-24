package io.github.mvanhalteren23.memento.messages

/**
 * Captures from the watch through the Zepp app's own notifications. Only Zepp counts, and only text
 * that starts with one of the words below: steps, sleep and sync notices are left alone, and nobody
 * else's message can add to the Inbox by starting with "todo:".
 */
object WatchRules {
    val PACKAGES = setOf("com.huami.watch.hmwatchmanager", "com.xiaomi.hm.health")
    private val PREFIX = Regex("^\\s*(?:#?memento\\b|to-?do\\b|idea\\b)\\s*[:,-]?\\s*", RegexOption.IGNORE_CASE)
    private val IDEA = Regex("^\\s*idea\\b", RegexOption.IGNORE_CASE)

    /** The thing to capture, or null if this notification isn't one. */
    fun capture(packageName: String?, title: String?, text: String?): String? {
        if (packageName !in PACKAGES) return null
        for (raw in listOf(text, title)) {
            val t = raw?.trim().orEmpty()
            val m = PREFIX.find(t) ?: continue
            val rest = t.substring(m.range.last + 1).trim()
            if (rest.isEmpty()) continue
            // "Idea: …" stays, because the server files it as an idea.
            return if (IDEA.containsMatchIn(t)) "Idea: $rest" else rest
        }
        return null
    }
}
