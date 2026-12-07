package io.github.mvanhalteren23.memento

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import io.github.mvanhalteren23.memento.ui.MessagesIntroActivity
import io.github.mvanhalteren23.memento.ui.button
import io.github.mvanhalteren23.memento.ui.column
import io.github.mvanhalteren23.memento.ui.para
import io.github.mvanhalteren23.memento.ui.title
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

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
                runCatching { Api(token).get("/api/android/me") }
                    .getOrNull()
                    ?.takeIf { it.ok }
                    ?.let { Payloads.me(it.body) }
            }
            if (me == null) {
                show(
                    "Couldn't connect",
                    "Check you're online, then tap Connect Android app in Memento's Settings again."
                )
                return@launch
            }
            SecureStore(this@LinkActivity).token = token
            Prefs(this@LinkActivity).apply {
                linkedName = me.name
                role = me.role
                partnerNames = me.partnerNames
                syncAuthError = null
            }
            Work.flushCaptures(this@LinkActivity)
            Work.scheduleFocus(this@LinkActivity)
            Work.refreshFocusNow(this@LinkActivity)

            setContentView(column {
                title("Connected as ${me.name}")
                para("Quick capture, the widget and the Quick Settings tile now save to your Memento.")
                if (me.canSendMessages) {
                    para("You can also let Memento read your one-on-one chat notifications for tasks. It's off until you turn it on.")
                    button("Set up message reading") {
                        startActivity(Intent(this@LinkActivity, MessagesIntroActivity::class.java))
                        finish()
                    }
                }
                button("Done", primary = !me.canSendMessages) {
                    finish()
                }
            })
        }
    }

    private fun show(head: String, detail: String) {
        setContentView(column {
            title(head)
            if (detail.isNotEmpty()) {
                para(detail)
            }
            button("Close", primary = false) {
                finish()
            }
        })
    }
}
