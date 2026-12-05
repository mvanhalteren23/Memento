package io.github.mvanhalteren23.memento

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.speech.RecognizerIntent
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import io.github.mvanhalteren23.memento.ui.LinkHelp
import io.github.mvanhalteren23.memento.ui.dp
import java.util.UUID

/**
 * Instant capture: opens straight into listening (Android speech recognition), with a text
 * fallback, and takes text shared from other apps. Everything is queued first and sent through
 * the normal capture pipeline (/api/captures) with a client id, so nothing is lost offline and
 * nothing is saved twice.
 *
 * Entry points: the Quick Settings tile, the home-screen widget, the "Memento Capture" launcher
 * icon (pick it for Pixel Quick Tap), app shortcuts, and Share -> Memento.
 */
class CaptureActivity : ComponentActivity() {
    private lateinit var input: EditText
    private lateinit var status: TextView
    private var source = "phone"
    private var listenedOnce = false

    private val listen = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val heard = r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.trim()
        if (r.resultCode == RESULT_OK && !heard.isNullOrEmpty()) {
            source = "voice"
            save(heard)
        } else {
            showKeyboard() // cancelled or nothing heard: type instead
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setFinishOnTouchOutside(true)
        buildUi()
        if (SecureStore(this).token() == null) {
            status.text = LinkHelp.NOT_LINKED
        }
        val shared = sharedText(intent)
        when {
            shared != null -> {
                source = "share"
                save(shared)
            }
            savedInstanceState == null && intent?.getBooleanExtra(EXTRA_TYPE, false) != true -> startListening()
            else -> showKeyboard()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        sharedText(intent)?.let {
            source = "share"
            save(it)
        }
    }

    private fun buildUi() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(16))
        }
        TextView(this).apply {
            text = getString(R.string.capture_title)
            textSize = 20f
            root.addView(this)
        }
        input = EditText(this).apply {
            hint = getString(R.string.capture_hint)
            minLines = 2
            imeOptions = EditorInfo.IME_ACTION_DONE
            setRawInputType(EditorInfo.TYPE_CLASS_TEXT or EditorInfo.TYPE_TEXT_FLAG_CAP_SENTENCES or EditorInfo.TYPE_TEXT_FLAG_MULTI_LINE)
            setOnEditorActionListener { _, action, _ ->
                if (action == EditorInfo.IME_ACTION_DONE) {
                    save(text.toString())
                    true
                } else false
            }
        }
        root.addView(input, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        status = TextView(this).apply { textSize = 13f }
        root.addView(status)
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.END }
        row.addView(Button(this).apply {
            text = getString(R.string.capture_speak)
            isAllCaps = false
            setOnClickListener { startListening() }
        })
        row.addView(Button(this).apply {
            text = getString(R.string.capture_save)
            isAllCaps = false
            setOnClickListener { save(input.text.toString()) }
        })
        root.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContentView(root)
        window.setLayout((resources.displayMetrics.widthPixels * 0.92).toInt(), ViewGroup.LayoutParams.WRAP_CONTENT)
    }

    private fun startListening() {
        val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PROMPT, getString(R.string.capture_prompt))
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        try {
            listenedOnce = true
            listen.launch(i)
        } catch (e: ActivityNotFoundException) {
            status.text = getString(R.string.capture_no_speech)
            showKeyboard()
        }
    }

    private fun showKeyboard() {
        input.requestFocus()
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
    }

    private fun save(raw: String) {
        val text = raw.trim()
        if (text.isEmpty()) {
            showKeyboard()
            return
        }
        Sync.queueCapture(this, Payloads.PendingCapture(UUID.randomUUID().toString(), text, source, System.currentTimeMillis()))
        Work.flushCaptures(this)
        val linked = SecureStore(this).token() != null
        Toast.makeText(this, if (linked) R.string.capture_saved else R.string.capture_saved_unlinked, Toast.LENGTH_SHORT).show()
        finish()
    }

    private fun sharedText(i: Intent?): String? {
        if (i?.action != Intent.ACTION_SEND || i.type?.startsWith("text/") != true) return null
        return Payloads.sharedText(i.getStringExtra(Intent.EXTRA_SUBJECT), i.getStringExtra(Intent.EXTRA_TEXT)).takeIf { it.isNotBlank() }
    }

    companion object {
        /** Open with the keyboard instead of the microphone. */
        const val EXTRA_TYPE = "type"
    }
}
