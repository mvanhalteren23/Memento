package io.github.mvanhalteren23.memento.ui

import android.app.Activity
import android.graphics.Typeface
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView

/** Small helpers for the few native screens (everything else is the web app in the TWA). */
fun Activity.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

fun Activity.column(build: LinearLayout.() -> Unit): ScrollView {
    val col = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(20), dp(24), dp(20), dp(24))
        build()
    }
    return ScrollView(this).apply {
        fitsSystemWindows = true
        addView(col, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }
}

fun LinearLayout.title(text: String): TextView = TextView(context).also {
    it.text = text
    it.textSize = 24f
    it.setTypeface(it.typeface, Typeface.BOLD)
    it.setPadding(0, 0, 0, 24)
    addView(it)
}

fun LinearLayout.heading(text: String): TextView = TextView(context).also {
    it.text = text
    it.textSize = 18f
    it.setTypeface(it.typeface, Typeface.BOLD)
    it.setPadding(0, 36, 0, 8)
    addView(it)
}

fun LinearLayout.para(text: CharSequence): TextView = TextView(context).also {
    it.text = text
    it.textSize = 15f
    it.setLineSpacing(0f, 1.15f)
    it.setPadding(0, 6, 0, 6)
    addView(it)
}

fun LinearLayout.button(text: String, onClick: (View) -> Unit): Button = Button(context).also {
    it.text = text
    it.isAllCaps = false
    it.setOnClickListener(onClick)
    addView(it, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = 12 })
}

@Suppress("DEPRECATION")
fun LinearLayout.toggle(text: String, on: Boolean, onChange: (Boolean) -> Unit): Switch = Switch(context).also {
    it.text = text
    it.textSize = 16f
    it.isChecked = on
    it.gravity = Gravity.CENTER_VERTICAL
    it.setPadding(0, 12, 0, 12)
    it.setOnCheckedChangeListener { _, checked -> onChange(checked) }
    addView(it, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
}
