package io.github.mvanhalteren23.memento

import android.content.Context
import androidx.glance.appwidget.updateAll
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import io.github.mvanhalteren23.memento.widget.MementoWidget
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

object Work {
    private const val SOON_MIN = 1L
    // Reduced from 20 minutes to 2 minutes so non-partner message extraction feels responsive
    private const val LATER_MIN = 2L

    private val online = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

    fun flushCaptures(ctx: Context) {
        val req = OneTimeWorkRequestBuilder<FlushWorker>()
            .setInputData(workDataOf("kind" to "captures"))
            .setConstraints(online)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(ctx)
            .enqueueUniqueWork("flush-captures", ExistingWorkPolicy.APPEND_OR_REPLACE, req)
    }

    fun flushMessages(ctx: Context, soon: Boolean) {
        val delayMin = if (soon) SOON_MIN else LATER_MIN
        val req = OneTimeWorkRequestBuilder<FlushWorker>()
            .setInputData(workDataOf("kind" to "messages"))
            .setConstraints(online)
            .setInitialDelay(delayMin, TimeUnit.MINUTES)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 2, TimeUnit.MINUTES)
            .build()
        val uniqueName = if (soon) "flush-messages-soon" else "flush-messages"
        val policy = if (soon) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP
        WorkManager.getInstance(ctx).enqueueUniqueWork(uniqueName, policy, req)
    }

    fun scheduleFocus(ctx: Context) {
        val req = PeriodicWorkRequestBuilder<FocusWorker>(30, TimeUnit.MINUTES)
            .setConstraints(online)
            .build()
        WorkManager.getInstance(ctx)
            .enqueueUniquePeriodicWork("widget-focus", ExistingPeriodicWorkPolicy.KEEP, req)
    }

    fun refreshFocusNow(ctx: Context) {
        val req = OneTimeWorkRequestBuilder<FocusWorker>()
            .setInputData(workDataOf("force" to true))
            .setConstraints(online)
            .build()
        WorkManager.getInstance(ctx)
            .enqueueUniqueWork("widget-focus-now", ExistingWorkPolicy.REPLACE, req)
    }

    fun performFocusAction(ctx: Context, action: String) {
        val req = OneTimeWorkRequestBuilder<FocusWorker>()
            .setInputData(workDataOf("force" to true, "focus_action" to action))
            .setConstraints(online)
            .build()
        WorkManager.getInstance(ctx)
            .enqueueUniqueWork("widget-focus-action", ExistingWorkPolicy.REPLACE, req)
    }
}

class FlushWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val kind = inputData.getString("kind")
        val outcome = if (kind == "messages") {
            Sync.flushMessages(applicationContext)
        } else {
            Sync.flushCaptures(applicationContext)
        }
        MementoWidget().updateAll(applicationContext)
        when (outcome) {
            Sync.Outcome.DONE -> Result.success()
            Sync.Outcome.STOP -> Result.failure()
            Sync.Outcome.RETRY -> if (runAttemptCount < 20) Result.retry() else Result.failure()
        }
    }
}

class FocusWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val action = inputData.getString("focus_action")
        val force = inputData.getBoolean("force", false)
        val outcome = when {
            !action.isNullOrBlank() -> Sync.performFocusAction(applicationContext, action)
            force -> Sync.refreshFocus(applicationContext)
            else -> Sync.refreshFocusIfUseful(applicationContext)
        }
        if (outcome == Sync.Outcome.RETRY) Result.retry() else Result.success()
    }
}
