package io.github.mvanhalteren23.memento

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import com.google.androidbrowserhelper.trusted.LauncherActivity
import io.github.mvanhalteren23.memento.ui.button
import io.github.mvanhalteren23.memento.ui.column
import io.github.mvanhalteren23.memento.ui.dp
import io.github.mvanhalteren23.memento.ui.para
import io.github.mvanhalteren23.memento.ui.title

class StartActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val report = CrashReport.pending(this)
        if (report == null) {
            openWebApp()
            return
        }
        window.setBackgroundDrawableResource(R.color.paper)
        setContentView(column {
            title("Memento crashed last time")
            para("These details stay on this phone. Tap Copy details and paste them to whoever helps you with Memento.")
            button("Copy details") {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Memento crash report", report))
                Toast.makeText(this@StartActivity, "Copied", Toast.LENGTH_SHORT).show()
            }
            button("Dismiss", primary = false) {
                CrashReport.clear(this@StartActivity)
                openWebApp()
            }
            addView(TextView(context).apply {
                text = report
                textSize = 11f
                typeface = Typeface.MONOSPACE
                setTextIsSelectable(true)
                setPadding(0, dp(16), 0, 0)
            })
        })
    }

    private fun openWebApp() {
        startActivity(
            Intent(this, LauncherActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
        )
        finish()
    }
}
