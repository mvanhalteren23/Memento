package io.github.mvanhalteren23.memento

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.glance.appwidget.updateAll
import io.github.mvanhalteren23.memento.widget.MementoWidget
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

object Notifications {
    const val CHANNEL_SUGGESTIONS = "memento_suggestions"
    const val CHANNEL_CAPTURE_BAR = "memento_capture_bar"
    private const val PERSISTENT_BAR_ID = 9001

    fun ensureChannels(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val suggestions = NotificationChannel(
            CHANNEL_SUGGESTIONS,
            "Suggested tasks from messages",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "One-tap approval when Memento finds an ask or appointment in your texts"
        }
        val captureBar = NotificationChannel(
            CHANNEL_CAPTURE_BAR,
            "Quick capture bar",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Silent persistent bar in your notification shade for 1-tap voice or text capture"
            setShowBadge(false)
        }
        nm.createNotificationChannels(listOf(suggestions, captureBar))
    }

    private fun canPost(ctx: Context): Boolean {
        return ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun showSuggestionNotification(ctx: Context, s: Payloads.ExtractedSuggestion) {
        if (!canPost(ctx)) return
        ensureChannels(ctx)
        val notifId = s.id.hashCode()

        fun actionIntent(decision: String, reqCodeOffset: Int): PendingIntent {
            val intent = Intent(ctx, SuggestionActionReceiver::class.java).apply {
                putExtra("suggestion_id", s.id)
                putExtra("decision", decision)
                putExtra("notif_id", notifId)
            }
            return PendingIntent.getBroadcast(
                ctx,
                notifId + reqCodeOffset,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        val notif = NotificationCompat.Builder(ctx, CHANNEL_SUGGESTIONS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Suggested from ${s.sender}")
            .setContentText(s.title)
            .setStyle(NotificationCompat.BigTextStyle().bigText(s.title))
            .setAutoCancel(true)
            .addAction(0, "⚡ Do Today", actionIntent("today", 1))
            .addAction(0, "📥 Inbox", actionIntent("inbox", 2))
            .addAction(0, "Dismiss", actionIntent("dismiss", 3))
            .build()

        NotificationManagerCompat.from(ctx).notify(notifId, notif)
    }

    fun showPersistentCaptureBar(ctx: Context) {
        if (!canPost(ctx)) return
        ensureChannels(ctx)

        val speakIntent = Intent(ctx, CaptureActivity::class.java).apply {
            putExtra(CaptureActivity.EXTRA_TYPE, false)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val typeIntent = Intent(ctx, CaptureActivity::class.java).apply {
            putExtra(CaptureActivity.EXTRA_TYPE, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }

        val speakPending = PendingIntent.getActivity(
            ctx, 9101, speakIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val typePending = PendingIntent.getActivity(
            ctx, 9102, typeIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val focusTitle = Prefs(ctx).focusTitle ?: "Tap to capture a thought before it slips"
        val notif = NotificationCompat.Builder(ctx, CHANNEL_CAPTURE_BAR)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Memento Quick Capture")
            .setContentText("Today: $focusTitle")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(typePending)
            .addAction(R.drawable.ic_mic, "🎤 Speak", speakPending)
            .addAction(R.drawable.ic_add, "⌨️ Type", typePending)
            .build()

        NotificationManagerCompat.from(ctx).notify(PERSISTENT_BAR_ID, notif)
    }

    fun hidePersistentCaptureBar(ctx: Context) {
        NotificationManagerCompat.from(ctx).cancel(PERSISTENT_BAR_ID)
    }
}

class SuggestionActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val suggestionId = intent.getStringExtra("suggestion_id") ?: return
        val decision = intent.getStringExtra("decision") ?: return
        val notifId = intent.getIntExtra("notif_id", 0)

        NotificationManagerCompat.from(context).cancel(notifId)
        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                Sync.decideSuggestion(context.applicationContext, suggestionId, decision)
                MementoWidget().updateAll(context.applicationContext)
            } finally {
                pendingResult.finish()
            }
        }
    }
}
