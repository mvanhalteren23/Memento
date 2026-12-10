package io.github.mvanhalteren23.memento

import android.content.Context
import android.os.Build
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.time.Instant
import kotlin.system.exitProcess

/**
 * Keeps the last crash on the phone (never uploaded) so the next launch can show it with a
 * "Copy details" button. Only technical facts: time, app and Android version, device model and
 * the stack trace.
 */
object CrashReport {
    const val FILE_NAME = "last_crash.txt"
    private const val MAX_CHARS = 20_000

    @Volatile private var installed = false

    /** Call from Application.attachBaseContext, before ContentProviders / androidx.startup run. */
    fun install(base: Context) {
        if (installed) return
        installed = true
        Thread.setDefaultUncaughtExceptionHandler(handler(base.filesDir, Thread.getDefaultUncaughtExceptionHandler()))
    }

    /** Saves the report into [dir], then lets [previous] (Android's "keeps stopping") run as usual. */
    fun handler(dir: File, previous: Thread.UncaughtExceptionHandler?) = Thread.UncaughtExceptionHandler { thread, error ->
            try {
                File(dir, FILE_NAME).writeText(
                    format(
                        error = error,
                        threadName = thread.name,
                        at = Instant.now(),
                        versionName = BuildConfig.VERSION_NAME,
                        versionCode = BuildConfig.VERSION_CODE,
                        androidRelease = Build.VERSION.RELEASE ?: "?",
                        sdk = Build.VERSION.SDK_INT,
                        device = "${Build.MANUFACTURER} ${Build.MODEL}",
                    ),
                )
            } catch (_: Throwable) {
                // Never let crash reporting itself get in the way.
            }
            if (previous != null) previous.uncaughtException(thread, error) else exitProcess(10)
        }

    fun format(
        error: Throwable,
        threadName: String,
        at: Instant,
        versionName: String,
        versionCode: Int,
        androidRelease: String,
        sdk: Int,
        device: String,
    ): String {
        val trace = StringWriter().also { error.printStackTrace(PrintWriter(it)) }.toString()
        return buildString {
            appendLine("Memento crash report")
            appendLine("When: $at")
            appendLine("App: $versionName ($versionCode)")
            appendLine("Android: $androidRelease (SDK $sdk)")
            appendLine("Device: $device")
            appendLine("Thread: $threadName")
            appendLine()
            append(trace)
        }.take(MAX_CHARS)
    }

    fun pending(ctx: Context): String? = File(ctx.filesDir, FILE_NAME).takeIf { it.isFile }?.let { runCatching { it.readText() }.getOrNull() }

    fun clear(ctx: Context) {
        File(ctx.filesDir, FILE_NAME).delete()
    }
}
