package io.github.mvanhalteren23.memento.ui

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.Manifest
import android.text.format.DateUtils
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationManagerCompat
import io.github.mvanhalteren23.memento.BuildConfig
import io.github.mvanhalteren23.memento.CaptureActivity
import io.github.mvanhalteren23.memento.Geofences
import io.github.mvanhalteren23.memento.Payloads
import io.github.mvanhalteren23.memento.Prefs
import io.github.mvanhalteren23.memento.SecureStore
import io.github.mvanhalteren23.memento.Sync
import io.github.mvanhalteren23.memento.Work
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
                    Work.stopPlaces(this@PhoneSettingsActivity)
                    render()
                }
                para("To cut this phone off from the server too, disconnect it under Settings → Android app in Memento.")
            } else {
                para("Not connected. In Memento, open Settings → Connect Android app.")
            }
            val waiting = Sync.pendingCaptures(this@PhoneSettingsActivity)
            if (waiting > 0) para("$waiting capture(s) waiting to send.")
            val refused = Payloads.decodeCaptures(prefs.rejectedCaptures)
            if (refused.isNotEmpty()) {
                para("Memento couldn't accept these, so they were kept here:\n" + refused.joinToString("\n") { "• " + it.text.take(300) }).setTextIsSelectable(true)
                button("Clear these") {
                    prefs.rejectedCaptures = "[]"
                    render()
                }
            }
            button("Open Memento settings") { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.MEMENTO_URL + "/settings"))) }

            heading("Quick capture")
            para(
                "• Quick Settings: swipe down twice, tap the pencil, drag \"Memento\" into your tiles.\n" +
                    "• Home screen: long-press → Widgets → Memento.\n" +
                    "• Pixel Quick Tap (double-tap the back of the phone): Settings → System → Gestures → Quick Tap → Open app → \"Memento Capture\".\n" +
                    "• Share any text → Memento.",
            )
            para("To talk for as long as you like, tap the microphone on the keyboard itself. It keeps going through pauses.")
            toggle("Start listening automatically", prefs.autoListen) { prefs.autoListen = it }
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
                        if (on) prefs.startReadingNow() else prefs.messagesOn = false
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
                        para(messageStatus(prefs))
                    }
                }
            }
            if (linked) {
                heading("Place reminders")
                para("Say \"when I'm at Costco, get dog food\" and the phone buzzes when you arrive. Android watches the places; Memento never records where you are.")
                toggle("Place reminders", prefs.placesOn) { on -> if (on) turnOnPlaces() else turnOffPlaces() }
                if (prefs.placesOn) {
                    if (!Geofences.allowed(this@PhoneSettingsActivity)) {
                        para("Location access needs \"Allow all the time\" and \"Precise\", so it works while the phone is in your pocket.")
                        button("Allow location") { askLocation() }
                    } else {
                        val n = Geofences.stored(this@PhoneSettingsActivity).size
                        para(prefs.placesError ?: if (n == 0) "On. No open place reminders right now." else "On. Watching $n place${if (n == 1) "" else "s"}.")
                    }
                }
                heading("Watch")
                para("If Zepp shows a notification that starts with \"todo:\" or \"memento:\", Memento saves it. Needs notification access. Everything else from Zepp is left alone.")
                toggle("Save \"todo: …\" from Zepp", prefs.watchOn) { prefs.watchOn = it }
                if (prefs.watchOn && !listenerAllowed()) button("Allow notification access for the watch") { openListenerSettings() }
            }
        })
    }

    /** Answers "is it working?": what was last seen, what was skipped and why, and the last upload. */
    private fun messageStatus(prefs: Prefs): String {
        val s = prefs.stats()
        val names = mapOf("messages" to "Google Messages", "whatsapp" to "WhatsApp", "whatsapp_business" to "WhatsApp Business")
        val lines = mutableListOf("Notification access: on.")
        lines += prefs.lastFound?.let { (app, at) -> "Last message read: ${names[app] ?: app}, ${time(at)}." } ?: "No messages read yet. The next one-on-one text will show here."
        prefs.lastSkip?.let { (why, at) -> lines += "Last one skipped: $why, ${time(at)}." }
        prefs.lastUpload?.let { (what, at) -> lines += "Last upload: $what, ${time(at)}." }
        lines += "Today: ${s.found} read, ${s.skipped} skipped, ${s.sent} sent."
        if (prefs.partnerNames.isNotEmpty()) lines += "Goes straight to your Inbox: ${prefs.partnerNames.joinToString(" or ")} (must match the name in your Contacts)."
        return lines.joinToString("\n")
    }

    private fun time(at: Long): String = DateUtils.getRelativeDateTimeString(this, at, DateUtils.MINUTE_IN_MILLIS, DateUtils.WEEK_IN_MILLIS, 0).toString()

    private fun turnOnPlaces() {
        Prefs(this).placesOn = true
        Work.schedulePlaces(this)
        if (Geofences.allowed(this)) Work.syncPlaces(this) else askLocation()
        render()
    }

    private fun turnOffPlaces() {
        Prefs(this).placesOn = false
        Work.stopPlaces(this)
        render()
    }

    // Android wants two steps: location while using the app first, then "Allow all the time".
    private val askForeground = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (Geofences.granted(this, Manifest.permission.ACCESS_FINE_LOCATION)) askBackground.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else explainLocation()
    }
    private val askBackground = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) Work.syncPlaces(this) else explainLocation()
        render()
    }

    private fun askLocation() {
        val need = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33) need += Manifest.permission.POST_NOTIFICATIONS
        askForeground.launch(need.toTypedArray())
    }

    private fun explainLocation() {
        Toast.makeText(this, "Open Settings → Apps → Memento → Permissions → Location → Allow all the time", Toast.LENGTH_LONG).show()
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
