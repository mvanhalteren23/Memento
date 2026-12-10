package io.github.mvanhalteren23.memento.ui

import android.os.Bundle
import androidx.activity.ComponentActivity
import io.github.mvanhalteren23.memento.Prefs

/** First-run explanation before message reading is switched on. */
class MessagesIntroActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = Prefs(this)
        val naomi = prefs.partnerNames.firstOrNull() ?: "Naomi"
        setContentView(column {
            title("Tasks from your texts")
            para("Memento can read new messages from Google Messages and WhatsApp as they arrive, using their notifications.")
            heading("What it reads")
            para(
                "• Only one-on-one chats. Group chats are always skipped.\n" +
                    "• Only messages that arrive after you turn this on. Never your history.\n" +
                    "• Never your own messages.",
            )
            heading("What never leaves the phone")
            para("Verification and login codes, bank and card alerts, security alerts, and texts from short-code numbers are dropped on the phone before anything is sent.")
            heading("What happens to the rest")
            para(
                "• From $naomi: straight into your Inbox, tagged \"from $naomi\". A texted list becomes separate items.\n" +
                    "• From anyone else: Memento's AI looks for real asks and appointments and puts them in Suggested for you to approve. " +
                    "It never adds them by itself. Memento keeps only the suggestion, not the message.\n" +
                    "• Sent: the app (Messages or WhatsApp), the sender's name, the text, the time, and a scrambled chat id. Never phone numbers.",
            )
            heading("Turning it off")
            para("Switch \"Read messages\" off here any time, or turn off single apps. You can also remove notification access in Android Settings.")
            button("Turn on") {
                prefs.introSeen = true
                prefs.messagesOn = true
                finish()
            }
            button("Not now") { finish() }
        })
    }
}
