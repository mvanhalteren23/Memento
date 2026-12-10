package io.github.mvanhalteren23.memento

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CountDownTimer
import android.speech.RecognizerIntent
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.util.Base64
import android.view.Gravity
import android.view.View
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
import java.io.ByteArrayOutputStream
import java.util.UUID
import kotlin.math.min

class CaptureActivity : ComponentActivity() {
    private lateinit var input: EditText
    private lateinit var status: TextView
    private lateinit var saveBtn: Button
    private lateinit var splitChip: TextView
    private lateinit var imagePreviewBadge: TextView

    private var source: String = "phone"
    private var placement: String = "inbox" // "inbox" | "today"
    private var energy: String = "normal"   // "normal" | "quick"
    private var splitIntoMultiple: Boolean = true
    private var attachedImageBase64: String? = null
    private var listenedOnce: Boolean = false
    private var autoSaveTimer: CountDownTimer? = null

    private val listen = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { r ->
        val heard = r.data
            ?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            ?.firstOrNull()
            ?.trim()
            .orEmpty()

        if (r.resultCode == RESULT_OK && heard.isNotEmpty()) {
            source = "voice"
            val existing = input.text?.toString()?.trim().orEmpty()
            val combined = if (existing.isEmpty()) heard else "$existing\n$heard"
            input.setText(combined)
            input.setSelection(combined.length)
            updateSplitChip(combined)

            if (Prefs(this).voiceReviewWindowOn) {
                startVoiceGraceCountdown()
            } else {
                save(combined, keepOpen = false)
            }
        } else {
            showKeyboard()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setFinishOnTouchOutside(true)
        buildUi()

        if (SecureStore(this).token == null) {
            status.visibility = View.VISIBLE
            status.text = LinkHelp.NOT_LINKED
        }

        // Handle incoming share intents (text/plain OR image/* screenshots)
        if (handleIncomingShare(intent)) {
            return
        }

        val preferTyping = intent.getBooleanExtra(EXTRA_TYPE, false)
        if (!preferTyping && !listenedOnce) {
            startListening()
        } else {
            showKeyboard()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingShare(intent)
    }

    override fun onDestroy() {
        cancelAutoSaveTimer()
        super.onDestroy()
    }

    private fun handleIncomingShare(intent: Intent): Boolean {
        if (intent.action != Intent.ACTION_SEND) return false
        val mime = intent.type.orEmpty()

        if (mime.startsWith("text/")) {
            val shared = Payloads.sharedText(
                intent.getStringExtra(Intent.EXTRA_SUBJECT),
                intent.getStringExtra(Intent.EXTRA_TEXT)
            )
            if (shared.isNotBlank()) {
                source = "share"
                val parts = Payloads.splitBrainDump(shared)
                if (parts.size > 1) {
                    input.setText(shared)
                    updateSplitChip(shared)
                    showKeyboard()
                } else {
                    save(shared, keepOpen = false)
                }
                return true
            }
        } else if (mime.startsWith("image/")) {
            val uri = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (uri != null) {
                source = "screenshot"
                attachedImageBase64 = encodeImageUriToBase64(uri)
                if (attachedImageBase64 != null) {
                    imagePreviewBadge.visibility = View.VISIBLE
                    imagePreviewBadge.text = "📸 Screenshot attached — add an optional note or tap Save"
                    input.hint = "Optional note for this screenshot (or leave blank for AI extraction)"
                    showKeyboard()
                    return true
                }
            }
        }
        return false
    }

    private fun encodeImageUriToBase64(uri: Uri): String? {
        return runCatching {
            contentResolver.openInputStream(uri)?.use { stream ->
                val original = BitmapFactory.decodeStream(stream) ?: return null
                val maxDim = 1280f
                val scale = min(1f, min(maxDim / original.width, maxDim / original.height))
                val scaled = if (scale < 1f) {
                    Bitmap.createScaledBitmap(
                        original,
                        (original.width * scale).toInt().coerceAtLeast(1),
                        (original.height * scale).toInt().coerceAtLeast(1),
                        true
                    )
                } else {
                    original
                }
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, 80, out)
                Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            }
        }.getOrNull()
    }

    private fun buildUi() {
        val cardDrawable = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(24).toFloat()
            setColor(Color.parseColor("#F6F3EE"))
            setStroke(dp(1), Color.parseColor("#E0DAD0"))
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardDrawable
            setPadding(dp(20), dp(20), dp(20), dp(16))

            addView(TextView(context).apply {
                text = getString(R.string.capture_title)
                textSize = 19f
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(Color.parseColor("#1F2A26"))
                setPadding(0, 0, 0, dp(10))
            })

            imagePreviewBadge = TextView(context).apply {
                visibility = View.GONE
                textSize = 13f
                setTextColor(Color.parseColor("#2F6B5A"))
                background = pillDrawable("#DCE8E3", "#2F6B5A")
                setPadding(dp(12), dp(8), dp(12), dp(8))
            }
            addView(imagePreviewBadge, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(10) })

            input = EditText(context).apply {
                hint = getString(R.string.capture_hint)
                setHintTextColor(Color.parseColor("#6B746F"))
                setTextColor(Color.parseColor("#1F2A26"))
                textSize = 16f
                minLines = 2
                maxLines = 6
                background = pillDrawable("#EDE8DF", "#D5CFC3", cornerDp = 14)
                setPadding(dp(14), dp(12), dp(14), dp(12))
                inputType = InputType.TYPE_CLASS_TEXT or
                    InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or
                    InputType.TYPE_TEXT_FLAG_MULTI_LINE
                imeOptions = EditorInfo.IME_ACTION_DONE
                setHorizontallyScrolling(false)
                maxLines = 6

                setOnEditorActionListener { v, actionId, _ ->
                    if (actionId == EditorInfo.IME_ACTION_DONE) {
                        save(v.text.toString(), keepOpen = false)
                        true
                    } else {
                        false
                    }
                }

                addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                        cancelAutoSaveTimer()
                        updateSplitChip(s?.toString().orEmpty())
                    }
                    override fun afterTextChanged(s: Editable?) {}
                })

                setOnClickListener { cancelAutoSaveTimer() }
            }
            addView(input, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ))

            splitChip = TextView(context).apply {
                visibility = View.GONE
                textSize = 13f
                setPadding(dp(12), dp(6), dp(12), dp(6))
                setOnClickListener {
                    cancelAutoSaveTimer()
                    splitIntoMultiple = !splitIntoMultiple
                    updateSplitChip(input.text?.toString().orEmpty())
                }
            }
            addView(splitChip, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) })

            val chipRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.START or Gravity.CENTER_VERTICAL
                setPadding(0, dp(10), 0, dp(4))
            }

            lateinit var todayChip: TextView
            lateinit var quickChip: TextView

            fun refreshContextChips() {
                val isToday = placement == "today"
                todayChip.background = pillDrawable(
                    if (isToday) "#2F6B5A" else "#EDE8DF",
                    if (isToday) "#2F6B5A" else "#D5CFC3"
                )
                todayChip.setTextColor(Color.parseColor(if (isToday) "#FFFFFF" else "#1F2A26"))

                val isQuick = energy == "quick"
                quickChip.background = pillDrawable(
                    if (isQuick) "#2F6B5A" else "#EDE8DF",
                    if (isQuick) "#2F6B5A" else "#D5CFC3"
                )
                quickChip.setTextColor(Color.parseColor(if (isQuick) "#FFFFFF" else "#1F2A26"))
            }

            todayChip = TextView(context).apply {
                text = "⚡ Do Today"
                textSize = 13f
                setPadding(dp(12), dp(6), dp(12), dp(6))
                setOnClickListener {
                    cancelAutoSaveTimer()
                    placement = if (placement == "today") "inbox" else "today"
                    refreshContextChips()
                }
            }
            quickChip = TextView(context).apply {
                text = "🌱 Quick / Low energy"
                textSize = 13f
                setPadding(dp(12), dp(6), dp(12), dp(6))
                setOnClickListener {
                    cancelAutoSaveTimer()
                    energy = if (energy == "quick") "normal" else "quick"
                    refreshContextChips()
                }
            }
            refreshContextChips()

            chipRow.addView(todayChip, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { rightMargin = dp(8) })
            chipRow.addView(quickChip)
            addView(chipRow)

            status = TextView(context).apply {
                visibility = View.GONE
                textSize = 13f
                setTextColor(Color.parseColor("#6B746F"))
                setPadding(0, dp(6), 0, 0)
            }
            addView(status)

            val actionRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.END or Gravity.CENTER_VERTICAL
                setPadding(0, dp(12), 0, 0)

                val speakBtn = Button(context).apply {
                    text = getString(R.string.capture_speak)
                    isAllCaps = false
                    setTextColor(Color.parseColor("#1F2A26"))
                    background = pillDrawable("#EDE8DF", "#D5CFC3")
                    setPadding(dp(14), dp(8), dp(14), dp(8))
                    setOnClickListener {
                        cancelAutoSaveTimer()
                        startListening()
                    }
                }
                addView(speakBtn, LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { rightMargin = dp(8) })

                val anotherBtn = Button(context).apply {
                    text = getString(R.string.capture_save_another)
                    isAllCaps = false
                    setTextColor(Color.parseColor("#2F6B5A"))
                    background = pillDrawable("#DCE8E3", "#2F6B5A")
                    setPadding(dp(14), dp(8), dp(14), dp(8))
                    setOnClickListener {
                        cancelAutoSaveTimer()
                        save(input.text.toString(), keepOpen = true)
                    }
                }
                addView(anotherBtn, LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { rightMargin = dp(8) })

                saveBtn = Button(context).apply {
                    text = getString(R.string.capture_save)
                    isAllCaps = false
                    setTextColor(Color.WHITE)
                    background = pillDrawable("#2F6B5A", "#2F6B5A")
                    setPadding(dp(18), dp(8), dp(18), dp(8))
                    setOnClickListener {
                        cancelAutoSaveTimer()
                        save(input.text.toString(), keepOpen = false)
                    }
                }
                addView(saveBtn)
            }
            addView(actionRow)
        }

        setContentView(root)
        window?.apply {
            setGravity(Gravity.BOTTOM)
            setLayout(
                (resources.displayMetrics.widthPixels * 0.96).toInt(),
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            attributes = attributes.apply {
                verticalMargin = 0.02f
            }
        }
    }

    private fun updateSplitChip(raw: String) {
        val parts = Payloads.splitBrainDump(raw)
        if (parts.size > 1) {
            splitChip.visibility = View.VISIBLE
            if (splitIntoMultiple) {
                splitChip.text = "✨ Splitting into ${parts.size} separate tasks (tap to keep as 1)"
                splitChip.background = pillDrawable("#DCE8E3", "#2F6B5A")
                splitChip.setTextColor(Color.parseColor("#2F6B5A"))
            } else {
                splitChip.text = "Saving as 1 item (tap to split into ${parts.size} tasks)"
                splitChip.background = pillDrawable("#EDE8DF", "#D5CFC3")
                splitChip.setTextColor(Color.parseColor("#6B746F"))
            }
        } else {
            splitChip.visibility = View.GONE
        }
    }

    private fun startVoiceGraceCountdown() {
        cancelAutoSaveTimer()
        status.visibility = View.VISIBLE
        status.text = "Tap text to edit, or tap Speak to add more…"
        autoSaveTimer = object : CountDownTimer(3200, 200) {
            override fun onTick(millisUntilFinished: Long) {
                val secs = (millisUntilFinished / 1000) + 1
                saveBtn.text = "Saving in ${secs}s…"
            }
            override fun onFinish() {
                saveBtn.text = getString(R.string.capture_save)
                save(input.text?.toString().orEmpty(), keepOpen = false)
            }
        }.start()
    }

    private fun cancelAutoSaveTimer() {
        autoSaveTimer?.cancel()
        autoSaveTimer = null
        if (::saveBtn.isInitialized) {
            saveBtn.text = getString(R.string.capture_save)
        }
    }

    private fun pillDrawable(fillHex: String, strokeHex: String, cornerDp: Int = 20): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(cornerDp).toFloat()
            setColor(Color.parseColor(fillHex))
            setStroke(dp(1), Color.parseColor(strokeHex))
        }
    }

    private fun startListening() {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PROMPT, getString(R.string.capture_prompt))
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        try {
            listenedOnce = true
            listen.launch(intent)
        } catch (_: ActivityNotFoundException) {
            status.visibility = View.VISIBLE
            status.text = getString(R.string.capture_no_speech)
            showKeyboard()
        }
    }

    private fun showKeyboard() {
        input.requestFocus()
        window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
    }

    private fun save(raw: String, keepOpen: Boolean) {
        val text = raw.trim()
        val hasImage = !attachedImageBase64.isNullOrBlank()
        if (text.isEmpty() && !hasImage) {
            showKeyboard()
            return
        }

        val itemsToQueue = if (splitIntoMultiple && text.isNotEmpty()) {
            Payloads.splitBrainDump(text)
        } else {
            listOf(text.ifEmpty { "Screenshot capture" })
        }

        val now = System.currentTimeMillis()
        itemsToQueue.forEachIndexed { index, itemText ->
            Sync.queueCapture(
                this,
                Payloads.PendingCapture(
                    clientId = UUID.randomUUID().toString(),
                    text = itemText,
                    source = source,
                    capturedAt = now + index,
                    placement = placement,
                    energy = energy,
                    imageBase64 = if (index == 0) attachedImageBase64 else null
                )
            )
        }
        Work.flushCaptures(this)

        val linked = SecureStore(this).token != null
        val toastMsg = when {
            !linked -> getString(R.string.capture_saved_unlinked)
            itemsToQueue.size > 1 -> "Saved ${itemsToQueue.size} items to Memento"
            placement == "today" -> "Added to Today"
            else -> getString(R.string.capture_saved)
        }
        Toast.makeText(this, toastMsg, Toast.LENGTH_SHORT).show()

        if (keepOpen) {
            input.setText("")
            attachedImageBase64 = null
            imagePreviewBadge.visibility = View.GONE
            splitChip.visibility = View.GONE
            source = "phone"
            showKeyboard()
        } else {
            finish()
        }
    }

    companion object {
        const val EXTRA_TYPE = "type"
    }
}
