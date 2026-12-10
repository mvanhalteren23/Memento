package io.github.mvanhalteren23.memento

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import io.github.mvanhalteren23.memento.ui.PhoneSettingsActivity
import io.github.mvanhalteren23.memento.ui.button
import io.github.mvanhalteren23.memento.ui.column
import io.github.mvanhalteren23.memento.ui.para
import io.github.mvanhalteren23.memento.ui.title
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * memento://link?token=… from web Settings → "Connect Android app". The token is checked with the
 * server, then kept only in encrypted storage. The server address is fixed in the app, so a link
 * can't point the app somewhere else.
 */
class LinkActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val data = intent?.data
        val token = Payloads.linkToken(data?.scheme, data?.host, data?.getQueryParameter("token"))
        if (token == null) {
            show("That link didn't work", "Open Memento → Settings → Connect Android app again.")
            return
        }
        show("Connecting…", "")
        lifecycleScope.launch {
            val me = withContext(Dispatchers.IO) {
                runCatching { Api(token).get("/api/android/me") }.getOrNull()?.takeIf { it.ok }?.let { Payloads.me(it.body) }
            }
            if (me == null) {
                show("Couldn't connect", "Check you're online, then tap Connect Android app in Memento's Settings again.")
                return@launch
            }
            SecureStore(this@LinkActivity).setToken(token)
            val prefs = Prefs(this@LinkActivity)
            prefs.linkedName = me.name
            prefs.role = me.role
            prefs.partnerNames = me.partnerNames
            Work.flushCaptures(this@LinkActivity) // anything captured before linking
            Work.scheduleFocus(this@LinkActivity)
            Work.refreshFocusNow(this@LinkActivity)
            setContentView(column {
                title("Connected as ${me.name}")
                para("Quick capture, the widget and the Quick Settings tile now save to your Memento.")
                if (me.canSendMessages) {
                    para("You can also let Memento read your one-on-one Messages and WhatsApp chats for tasks. It's off until you turn it on.")
                    button("Set up message reading") {
                        startActivity(Intent(this@LinkActivity, PhoneSettingsActivity::class.java))
                        finish()
                    }
                }
                button("Done") { finish() }
            })
        }
    }

    private fun show(head: String, body: String) {
        setContentView(column {
            title(head)
            if (body.isNotEmpty()) para(body)
            button("Close") { finish() }
        })
    }
}
