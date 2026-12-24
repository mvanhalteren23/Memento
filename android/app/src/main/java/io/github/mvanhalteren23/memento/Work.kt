package io.github.mvanhalteren23.memento

import android.content.Context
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
import androidx.glance.appwidget.updateAll
import java.util.concurrent.TimeUnit

/** WorkManager jobs: the offline capture queue, batched message uploads, and the widget refresh. */
object Work {
    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Captures go as soon as there's a network (offline ones wait, and survive reboots). */
    fun flushCaptures(ctx: Context) {
        val req = OneTimeWorkRequestBuilder<FlushWorker>()
            .setInputData(workDataOf("kind" to "captures"))
            .setConstraints(online)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(ctx).enqueueUniqueWork("flush-captures", ExistingWorkPolicy.APPEND_OR_REPLACE, req)
    }

    /** "Done" on a place reminder, and "this place fired". */
    fun flushReports(ctx: Context) = once(ctx, "flush-reports", "reports", online = true)

    /** Fetch place reminders. After a capture there's a short wait, so the server has read "at Costco" first. */
    fun syncPlaces(ctx: Context, delayMin: Long = 0) {
        if (Prefs(ctx).placesOn) once(ctx, "sync-places", "places", online = true, delayMin = delayMin)
    }

    /** Watch the stored places again (restart, app update, permission change). No network. */
    fun registerPlaces(ctx: Context, force: Boolean = false, delayMin: Long = 0) =
        once(ctx, "register-places", if (force) "register-force" else "register", online = false, delayMin = delayMin)

    /** App opened: refresh names and places, at most every 30 minutes (the database is awake anyway). */
    fun onAppOpened(ctx: Context) {
        val prefs = Prefs(ctx)
        if (prefs.linkedName == null || System.currentTimeMillis() - prefs.openedSyncAt < 30 * 60_000L) return
        prefs.openedSyncAt = System.currentTimeMillis()
        once(ctx, "app-opened", "opened", online = true)
    }

    /** Once a day, so places changed on the web or by Naomi are picked up even if the app isn't opened. */
    fun schedulePlaces(ctx: Context) {
        val req = PeriodicWorkRequestBuilder<FlushWorker>(24, TimeUnit.HOURS).setInputData(workDataOf("kind" to "places")).setConstraints(online).build()
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("daily-places", ExistingPeriodicWorkPolicy.KEEP, req)
    }

    fun stopPlaces(ctx: Context) {
        WorkManager.getInstance(ctx).cancelUniqueWork("daily-places")
        registerPlaces(ctx, force = true) // placesOn is off, so this clears them
    }

    private fun once(ctx: Context, name: String, kind: String, online: Boolean, delayMin: Long = 0) {
        val b = OneTimeWorkRequestBuilder<FlushWorker>()
            .setInputData(workDataOf("kind" to kind))
            .setInitialDelay(delayMin, TimeUnit.MINUTES)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
        if (online) b.setConstraints(this.online)
        WorkManager.getInstance(ctx).enqueueUniqueWork(name, ExistingWorkPolicy.REPLACE, b.build())
    }

    /**
     * Messages are batched so a busy chat doesn't wake the database for every text:
     * Naomi's go after about [SOON_MIN] minutes, everyone else's after [LATER_MIN].
     * A sooner upload replaces a later one; a later one never delays a sooner one.
     */
    fun flushMessages(ctx: Context, soon: Boolean) {
        val req = OneTimeWorkRequestBuilder<FlushWorker>()
            .setInputData(workDataOf("kind" to "messages"))
            .setConstraints(online)
            .setInitialDelay(if (soon) SOON_MIN else LATER_MIN, TimeUnit.MINUTES)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
            .build()
        WorkManager.getInstance(ctx).enqueueUniqueWork(
            if (soon) "flush-messages-soon" else "flush-messages",
            ExistingWorkPolicy.KEEP,
            req,
        )
    }

    /** Widget refresh: every 30 minutes at most (and usually skipped, see Sync.refreshFocusIfUseful). */
    fun scheduleFocus(ctx: Context) {
        val req = PeriodicWorkRequestBuilder<FocusWorker>(30, TimeUnit.MINUTES).setConstraints(online).build()
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("widget-focus", ExistingPeriodicWorkPolicy.KEEP, req)
    }

    fun refreshFocusNow(ctx: Context) {
        val req = OneTimeWorkRequestBuilder<FocusWorker>().setInputData(workDataOf("force" to true)).setConstraints(online).build()
        WorkManager.getInstance(ctx).enqueueUniqueWork("widget-focus-now", ExistingWorkPolicy.REPLACE, req)
    }

    const val SOON_MIN = 2L
    const val LATER_MIN = 20L
}

class FlushWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val ctx = applicationContext
        val outcome = when (inputData.getString("kind")) {
            "messages" -> Sync.flushMessages(ctx)
            "reports" -> Sync.flushReports(ctx)
            "places" -> Sync.syncPlaces(ctx)
            "register", "register-force" -> if (Geofences.register(ctx, force = inputData.getString("kind") == "register-force")) Sync.Outcome.DONE else Sync.Outcome.RETRY
            "opened" -> Sync.refreshMe(ctx).let { if (it == Sync.Outcome.DONE) Sync.syncPlaces(ctx) else it }
            else -> Sync.flushCaptures(ctx).also { if (it == Sync.Outcome.DONE) Work.syncPlaces(ctx, delayMin = 1) }
        }
        MementoWidget().updateAll(applicationContext)
        return when (outcome) {
            Sync.Outcome.DONE, Sync.Outcome.STOP -> Result.success()
            Sync.Outcome.RETRY -> if (runAttemptCount < 20) Result.retry() else Result.failure()
        }
    }
}

class FocusWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val outcome = if (inputData.getBoolean("force", false)) Sync.refreshFocus(applicationContext) else Sync.refreshFocusIfUseful(applicationContext)
        return if (outcome == Sync.Outcome.RETRY) Result.retry() else Result.success()
    }
}
