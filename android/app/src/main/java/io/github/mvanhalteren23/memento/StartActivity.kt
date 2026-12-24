package io.github.mvanhalteren23.memento

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import com.google.androidbrowserhelper.trusted.LauncherActivity
import io.github.mvanhalteren23.memento.ui.button
import io.github.mvanhalteren23.memento.ui.column
import io.github.mvanhalteren23.memento.ui.para
import io.github.mvanhalteren23.memento.ui.title

/**
 * The launcher icon. Normally it hands straight over to the Trusted Web Activity. If the app
 * crashed last time, it first shows the saved report so it can be copied and sent to us.
 */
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
                getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Memento crash report", report))
                Toast.makeText(this@StartActivity, "Copied", Toast.LENGTH_SHORT).show()
            }
            button("Dismiss") {
                CrashReport.clear(this@StartActivity)
                openWebApp()
            }
            addView(TextView(context).apply {
                text = report
                textSize = 11f
                typeface = Typeface.MONOSPACE
                setTextIsSelectable(true)
                setPadding(0, 32, 0, 0)
            })
        })
    }

    private fun openWebApp() {
        Work.onAppOpened(this)
        // NEW_TASK: LauncherActivity would otherwise restart itself in a new task anyway.
        startActivity(Intent(this, LauncherActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }
}
