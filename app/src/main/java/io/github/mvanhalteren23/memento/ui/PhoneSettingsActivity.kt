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
import io.github.mvanhalteren23.memento.Notifications
import io.github.mvanhalteren23.memento.Prefs
import io.github.mvanhalteren23.memento.SecureStore
import io.github.mvanhalteren23.memento.Sync
import io.github.mvanhalteren23.memento.messages.MessageListener
import io.github.mvanhalteren23.memento.messages.MessageRules

class PhoneSettingsActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        render()
    }

    override fun onResume() {
        super.onResume()
        render()
    }

    private fun render() {
        val prefs = Prefs(this)
        val linked = SecureStore(this).token != null && prefs.linkedName != null

        setContentView(column {
            title("Memento on this phone")

            prefs.syncAuthError?.let { err ->
                banner(err)
            }

            heading("Connection")
            if (linked) {
                para("Connected as ${prefs.linkedName}.")
                button("Disconnect this phone", primary = false) {
                    SecureStore(this@PhoneSettingsActivity).token = null
                    prefs.clearLink()
                    render()
                }
                para("To cut this phone off from the server too, disconnect it under Settings → Android app in Memento.")
            } else {
                para("Not connected. In Memento, open Settings → Connect Android app.")
                val waiting = Sync.pendingCaptures(this@PhoneSettingsActivity)
                if (waiting > 0) {
                    para("$waiting capture(s) waiting to send.")
                }
                button("Open Memento settings") {
                    startActivity(
                        Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("${BuildConfig.MEMENTO_URL.trimEnd('/')}/settings")
                        )
                    )
                }
            }

            heading("Quick capture & ADHD inputs")
            para(
                "• Quick Settings: swipe down twice, tap the pencil, drag \"Memento\" into your tiles.\n" +
                "• Home screen: long-press → Widgets → Memento (now includes 🎤 Voice, + Type, ✓ Done, and ↻ Next task).\n" +
                "• Pixel Quick Tap (double-tap the back of the phone): Settings → System → Gestures → Quick Tap → Open app → \"Memento Capture\".\n" +
                "• Share any text or screenshot → Memento."
            )

            toggle(
                "3-second review window after voice capture",
                prefs.voiceReviewWindowOn
            ) { enabled ->
                prefs.voiceReviewWindowOn = enabled
            }
            para("When on, speech fills the text box with a 3-second countdown so you can fix a word or append more speech before it saves.")

            toggle(
                "Persistent quick-capture bar in notification shade",
                prefs.persistentCaptureBarOn
            ) { enabled ->
                prefs.persistentCaptureBarOn = enabled
                if (enabled) {
                    Notifications.showPersistentCaptureBar(this@PhoneSettingsActivity)
                } else {
                    Notifications.hidePersistentCaptureBar(this@PhoneSettingsActivity)
                }
            }

            button("Try Quick Capture now", primary = false) {
                startActivity(
                    Intent(this@PhoneSettingsActivity, CaptureActivity::class.java)
                        .putExtra(CaptureActivity.EXTRA_TYPE, true)
                )
            }

            if (!linked || prefs.canReadMessages) {
                heading("Tasks from your texts")
                val partnerLabel = prefs.partnerNames
                    .takeIf { it.isNotEmpty() }
                    ?.joinToString(", ")
                    ?: "your designated partner"
                para("Reads one-on-one chat notifications. Texts from $partnerLabel go straight to your Inbox; real asks from anyone else become 1-tap suggestions. Group chats, your own messages, codes, bank alerts and short-code senders are never sent.")

                toggle("Read messages", prefs.messagesOn) { enabled ->
                    if (enabled && !prefs.introSeen) {
                        startActivity(Intent(this@PhoneSettingsActivity, MessagesIntroActivity::class.java))
                    } else {
                        prefs.messagesOn = enabled
                        render()
                    }
                }

                if (prefs.messagesOn) {
                    MessageRules.APP_LABELS.forEach { (appKey, label) ->
                        toggle(label, prefs.appOn(appKey)) { on ->
                            prefs.setAppOn(appKey, on)
                        }
                    }

                    if (!listenerAllowed()) {
                        para("Memento doesn't have notification access yet.")
                        button("Allow notification access") {
                            openListenerSettings()
                        }
                        para("If Android says it's a \"restricted setting\": open Settings → Apps → Memento → ⋮ (top right) → Allow restricted settings, then try again.")
                    } else {
                        para("Notification access: on.")
                    }
                }
            }
        })
    }

    private fun listenerAllowed(): Boolean {
        return NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)
    }

    private fun openListenerSettings() {
        val component = ComponentName(this, MessageListener::class.java)
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                startActivity(
                    Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).apply {
                        putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component.flattenToString())
                    }
                )
                return
            } catch (_: Exception) {
            }
        }
        startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }
}
