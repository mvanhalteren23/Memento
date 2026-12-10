package io.github.mvanhalteren23.memento.ui

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.core.app.NotificationManagerCompat
import io.github.mvanhalteren23.memento.BuildConfig
import io.github.mvanhalteren23.memento.CaptureActivity
import io.github.mvanhalteren23.memento.Prefs
import io.github.mvanhalteren23.memento.SecureStore
import io.github.mvanhalteren23.memento.Sync
import io.github.mvanhalteren23.memento.messages.MessageListener

/** The phone-only settings: connection, capture shortcuts, and message reading (Matt's phone only). */
class PhoneSettingsActivity : ComponentActivity() {
    override fun onResume() {
        super.onResume()
        render()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        render()
    }

    private fun listenerAllowed(): Boolean = packageName in NotificationManagerCompat.getEnabledListenerPackages(this)

    private fun render() {
        val prefs = Prefs(this)
        val linked = SecureStore(this).token() != null && prefs.linkedName != null
        setContentView(column {
            title("Memento on this phone")
            heading("Connection")
            if (linked) {
                para("Connected as ${prefs.linkedName}.")
                button("Disconnect this phone") {
                    SecureStore(this@PhoneSettingsActivity).setToken(null)
                    prefs.clearLink()
                    render()
                }
                para("To cut this phone off from the server too, disconnect it under Settings → Android app in Memento.")
            } else {
                para("Not connected. In Memento, open Settings → Connect Android app.")
            }
            val waiting = Sync.pendingCaptures(this@PhoneSettingsActivity)
            if (waiting > 0) para("$waiting capture(s) waiting to send.")
            button("Open Memento settings") { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.MEMENTO_URL + "/settings"))) }

            heading("Quick capture")
            para(
                "• Quick Settings: swipe down twice, tap the pencil, drag \"Memento\" into your tiles.\n" +
                    "• Home screen: long-press → Widgets → Memento.\n" +
                    "• Pixel Quick Tap (double-tap the back of the phone): Settings → System → Gestures → Quick Tap → Open app → \"Memento Capture\".\n" +
                    "• Share any text → Memento.",
            )
            button("Try it now") { startActivity(Intent(this@PhoneSettingsActivity, CaptureActivity::class.java)) }

            if (linked && prefs.canReadMessages) {
                heading("Tasks from your texts")
                para(
                    "Reads one-on-one Google Messages and WhatsApp chats from their notifications. Texts from " +
                        (prefs.partnerNames.firstOrNull() ?: "Naomi") + " go straight to your Inbox; real asks from anyone else become suggestions. " +
                        "Group chats, your own messages, codes, bank alerts and short-code senders are never sent.",
                )
                toggle("Read messages", prefs.messagesOn) { on ->
                    if (on && !prefs.introSeen) {
                        startActivity(Intent(this@PhoneSettingsActivity, MessagesIntroActivity::class.java))
                    } else {
                        prefs.messagesOn = on
                        render()
                    }
                }
                if (prefs.messagesOn) {
                    toggle("Google Messages", prefs.appOn("messages")) { prefs.setAppOn("messages", it) }
                    toggle("WhatsApp", prefs.appOn("whatsapp")) { prefs.setAppOn("whatsapp", it) }
                    toggle("WhatsApp Business", prefs.appOn("whatsapp_business")) { prefs.setAppOn("whatsapp_business", it) }
                    if (!listenerAllowed()) {
                        para("Memento doesn't have notification access yet.")
                        button("Allow notification access") { openListenerSettings() }
                        para(
                            "If Android says it's a \"restricted setting\": open Settings → Apps → Memento → ⋮ (top right) → " +
                                "Allow restricted settings, then try again.",
                        )
                    } else {
                        para("Notification access: on.")
                    }
                }
            }
        })
    }

    private fun openListenerSettings() {
        val component = ComponentName(this, MessageListener::class.java)
        val detail = if (Build.VERSION.SDK_INT >= 30) {
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component.flattenToString())
        } else null
        try {
            startActivity(detail ?: Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        } catch (e: Exception) {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }
    }
}
