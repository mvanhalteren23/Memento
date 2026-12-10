package io.github.mvanhalteren23.memento.ui

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView

fun Activity.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

fun Activity.column(build: LinearLayout.() -> Unit): ScrollView {
    val col = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundColor(Color.parseColor("#F6F3EE"))
        setPadding(dp(20), dp(24), dp(20), dp(32))
        build()
    }
    return ScrollView(this).apply {
        setBackgroundColor(Color.parseColor("#F6F3EE"))
        fitsSystemWindows = true
        addView(
            col,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        )
    }
}

fun LinearLayout.title(text: String) {
    val act = context as Activity
    addView(TextView(context).apply {
        this.text = text
        textSize = 24f
        setTextColor(Color.parseColor("#1F2A26"))
        setTypeface(typeface, Typeface.BOLD)
        setPadding(0, 0, 0, act.dp(12))
    })
}

fun LinearLayout.heading(text: String) {
    val act = context as Activity
    addView(TextView(context).apply {
        this.text = text
        textSize = 18f
        setTextColor(Color.parseColor("#1F2A26"))
        setTypeface(typeface, Typeface.BOLD)
        setPadding(0, act.dp(20), 0, act.dp(6))
    })
}

fun LinearLayout.para(text: String) {
    val act = context as Activity
    addView(TextView(context).apply {
        this.text = text
        textSize = 15f
        setTextColor(Color.parseColor("#38423E"))
        setLineSpacing(0f, 1.25f)
        setPadding(0, 0, 0, act.dp(8))
    })
}

fun LinearLayout.banner(text: String) {
    val act = context as Activity
    addView(TextView(context).apply {
        this.text = text
        textSize = 14f
        setTextColor(Color.parseColor("#8A4B08"))
        background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = act.dp(12).toFloat()
            setColor(Color.parseColor("#FDF3E7"))
            setStroke(act.dp(1), Color.parseColor("#F2D0A7"))
        }
        setPadding(act.dp(14), act.dp(10), act.dp(14), act.dp(10))
    }, LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
    ).apply { bottomMargin = act.dp(10) })
}

fun LinearLayout.button(text: String, primary: Boolean = true, onClick: () -> Unit) {
    val act = context as Activity
    addView(
        Button(context).apply {
            this.text = text
            isAllCaps = false
            textSize = 15f
            setTextColor(Color.parseColor(if (primary) "#FFFFFF" else "#1F2A26"))
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = act.dp(16).toFloat()
                setColor(Color.parseColor(if (primary) "#2F6B5A" else "#EDE8DF"))
                setStroke(act.dp(1), Color.parseColor(if (primary) "#2F6B5A" else "#D5CFC3"))
            }
            setPadding(act.dp(16), act.dp(12), act.dp(16), act.dp(12))
            setOnClickListener { onClick() }
        },
        LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = act.dp(10) }
    )
}

fun LinearLayout.toggle(text: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    val act = context as Activity
    addView(
        Switch(context).apply {
            this.text = text
            textSize = 16f
            setTextColor(Color.parseColor("#1F2A26"))
            isChecked = checked
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, act.dp(12), 0, act.dp(12))
            setOnCheckedChangeListener { _, isChecked -> onChange(isChecked) }
        },
        LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        )
    )
}
