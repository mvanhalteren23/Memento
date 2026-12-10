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
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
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
import io.github.mvanhalteren23.memento.Work

/**
 * Home-screen widget: a mic button (opens capture, listening) and the current Today focus item
 * (tap to open Memento). The focus is cached on the phone; see Sync.refreshFocusIfUseful.
 */
class MementoWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val prefs = Prefs(context)
        val title = prefs.focusTitle
        val count = prefs.focusCount
        val linked = prefs.linkedName != null
        provideContent { Content(title, count, linked) }
    }

    @Composable
    private fun Content(title: String?, count: Int, linked: Boolean) {
        val ink = ColorProvider(Color(0xFF1F2A26))
        Row(
            modifier = GlanceModifier.fillMaxSize().background(Color(0xFFF6F3EE)).cornerRadius(20.dp).padding(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = GlanceModifier.size(52.dp).background(Color(0xFF2F6B5A)).cornerRadius(26.dp)
                    .clickable(actionStartActivity<CaptureActivity>()),
                contentAlignment = Alignment.Center,
            ) {
                Image(provider = ImageProvider(R.drawable.ic_mic), contentDescription = "Capture", modifier = GlanceModifier.size(28.dp))
            }
            Spacer(GlanceModifier.width(12.dp))
            Column(modifier = GlanceModifier.fillMaxWidth().clickable(actionStartActivity<LauncherActivity>())) {
                Text(
                    text = if (count > 1) "Today · $count things" else "Today",
                    style = TextStyle(color = ColorProvider(Color(0xFF6B746F)), fontSize = 12.sp),
                )
                Text(
                    text = when {
                        !linked -> "Open Memento → Settings → Connect Android app"
                        title != null -> title
                        else -> "Nothing on Today yet"
                    },
                    maxLines = 2,
                    style = TextStyle(color = ink, fontSize = 15.sp, fontWeight = FontWeight.Medium),
                )
            }
        }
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
