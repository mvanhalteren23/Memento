package io.github.mvanhalteren23.memento.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import com.google.androidbrowserhelper.trusted.LauncherActivity
import io.github.mvanhalteren23.memento.CaptureActivity
import io.github.mvanhalteren23.memento.Prefs
import io.github.mvanhalteren23.memento.R
import io.github.mvanhalteren23.memento.SecureStore
import io.github.mvanhalteren23.memento.Sync
import io.github.mvanhalteren23.memento.Work

class MementoWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val prefs = Prefs(context)
        val linked = SecureStore(context).token != null && prefs.linkedName != null
        val title = prefs.focusTitle
        val count = prefs.focusCount
        val unsent = Sync.pendingCaptures(context)

        provideContent {
            Content(
                title = title,
                count = count,
                linked = linked,
                unsentCount = unsent
            )
        }
    }

    @Composable
    private fun Content(
        title: String?,
        count: Int,
        linked: Boolean,
        unsentCount: Int
    ) {
        val ink = ColorProvider(Color(0xFF1F2A26))
        val muted = ColorProvider(Color(0xFF6B746F))
        val paper = Color(0xFFF6F3EE)
        val brand = Color(0xFF2F6B5A)
        val softChip = Color(0xFFEDE8DF)

        Row(
            modifier = GlanceModifier
                .fillMaxWidth()
                .background(paper)
                .cornerRadius(20.dp)
                .padding(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // 1. Voice Capture Button (50dp circle, launches voice immediately)
            Box(
                modifier = GlanceModifier
                    .size(50.dp)
                    .background(brand)
                    .cornerRadius(25.dp)
                    .clickable(
                        actionStartActivity<CaptureActivity>(
                            actionParametersOf(ActionParameters.Key<Boolean>(CaptureActivity.EXTRA_TYPE) to false)
                        )
                    ),
                contentAlignment = Alignment.Center
            ) {
                Image(
                    provider = ImageProvider(R.drawable.ic_mic),
                    contentDescription = "Speak task",
                    modifier = GlanceModifier.size(26.dp)
                )
            }

            Spacer(modifier = GlanceModifier.width(6.dp))

            // 2. Type Capture Button (38dp pill, launches keyboard immediately without voice prompt)
            Box(
                modifier = GlanceModifier
                    .size(38.dp)
                    .background(softChip)
                    .cornerRadius(19.dp)
                    .clickable(
                        actionStartActivity<CaptureActivity>(
                            actionParametersOf(ActionParameters.Key<Boolean>(CaptureActivity.EXTRA_TYPE) to true)
                        )
                    ),
                contentAlignment = Alignment.Center
            ) {
                Image(
                    provider = ImageProvider(R.drawable.ic_add),
                    contentDescription = "Type task",
                    modifier = GlanceModifier.size(20.dp)
                )
            }

            Spacer(modifier = GlanceModifier.width(10.dp))

            // 3. Center Today Focus Column (tapping opens full Memento TWA)
            Column(
                modifier = GlanceModifier
                    .defaultWeight()
                    .clickable(actionStartActivity<LauncherActivity>())
            ) {
                val headerText = buildString {
                    append(if (count > 0) "Today · $count things" else "Today")
                    if (unsentCount > 0) append(" · $unsentCount waiting")
                }
                Text(
                    text = headerText,
                    style = TextStyle(color = muted, fontSize = 12.sp),
                    maxLines = 1
                )
                val bodyText = when {
                    !linked -> "Open Memento → Settings → Connect Android app"
                    !title.isNullOrBlank() -> title
                    else -> "Nothing on Today yet"
                }
                Text(
                    text = bodyText,
                    style = TextStyle(
                        color = ink,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium
                    ),
                    maxLines = 2
                )
            }

            // 4. Inline ADHD Actions: Complete (✓) & "Not Now / Shuffle Next" (↻)
            if (linked && !title.isNullOrBlank()) {
                Spacer(modifier = GlanceModifier.width(6.dp))
                Box(
                    modifier = GlanceModifier
                        .size(36.dp)
                        .background(softChip)
                        .cornerRadius(18.dp)
                        .clickable(actionRunCallback<SkipFocusAction>()),
                    contentAlignment = Alignment.Center
                ) {
                    Image(
                        provider = ImageProvider(R.drawable.ic_shuffle),
                        contentDescription = "Next task on Today",
                        modifier = GlanceModifier.size(18.dp)
                    )
                }

                Spacer(modifier = GlanceModifier.width(6.dp))
                Box(
                    modifier = GlanceModifier
                        .size(36.dp)
                        .background(Color(0xFFDCE8E3))
                        .cornerRadius(18.dp)
                        .clickable(actionRunCallback<CompleteFocusAction>()),
                    contentAlignment = Alignment.Center
                ) {
                    Image(
                        provider = ImageProvider(R.drawable.ic_check),
                        contentDescription = "Mark Focus task done",
                        modifier = GlanceModifier.size(18.dp)
                    )
                }
            }
        }
    }
}

class CompleteFocusAction : ActionCallback {
    override suspend fun onAction(
        context: Context,
        glanceId: GlanceId,
        parameters: ActionParameters
    ) {
        val prefs = Prefs(context)
        val remaining = (prefs.focusCount - 1).coerceAtLeast(0)
        prefs.focusTitle = if (remaining > 0) "✓ Done! Loading next on Today…" else "All done on Today!"
        prefs.focusCount = remaining
        MementoWidget().update(context, glanceId)
        Work.performFocusAction(context, "complete")
    }
}

class SkipFocusAction : ActionCallback {
    override suspend fun onAction(
        context: Context,
        glanceId: GlanceId,
        parameters: ActionParameters
    ) {
        val prefs = Prefs(context)
        prefs.focusTitle = "Cycling to next task…"
        MementoWidget().update(context, glanceId)
        Work.performFocusAction(context, "skip")
    }
}

class MementoWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = MementoWidget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        Work.scheduleFocus(context)
        Work.refreshFocusNow(context)
    }
}
