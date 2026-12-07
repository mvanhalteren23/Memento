package io.github.mvanhalteren23.memento

import android.content.Context
import android.os.Build
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.time.Instant
import kotlin.system.exitProcess

object CrashReport {
    private const val FILE_NAME = "last_crash.txt"
    private const val MAX_CHARS = 20_000
    private var installed = false

    fun install(base: Context) {
        if (installed) return
        installed = true
        val dir = base.filesDir
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler(handler(dir, previous))
    }

    fun handler(
        dir: File,
        previous: Thread.UncaughtExceptionHandler?
    ): Thread.UncaughtExceptionHandler {
        return Thread.UncaughtExceptionHandler { thread, error ->
            try {
                val report = format(
                    error = error,
                    threadName = thread.name ?: "unknown",
                    at = Instant.now().toString(),
                    versionName = BuildConfig.VERSION_NAME,
                    versionCode = BuildConfig.VERSION_CODE,
                    androidRelease = Build.VERSION.RELEASE ?: "?",
                    apiLevel = Build.VERSION.SDK_INT,
                    device = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
                )
                File(dir, FILE_NAME).writeText(report)
            } catch (_: Throwable) {
            }
            if (previous != null) {
                previous.uncaughtException(thread, error)
            } else {
                exitProcess(10)
            }
        }
    }

    fun format(
        error: Throwable,
        threadName: String,
        at: String,
        versionName: String,
        versionCode: Int,
        androidRelease: String,
        apiLevel: Int,
        device: String
    ): String {
        val trace = StringWriter().also { sw ->
            error.printStackTrace(PrintWriter(sw))
        }.toString()
        return buildString {
            appendLine("Memento crash report")
            appendLine("When: $at")
            appendLine("App: $versionName ($versionCode)")
            appendLine("Android: $androidRelease (SDK $apiLevel)")
            appendLine("Device: $device")
            appendLine("Thread: $threadName")
            appendLine()
            append(trace)
        }.take(MAX_CHARS)
    }

    fun pending(ctx: Context): String? {
        val f = File(ctx.filesDir, FILE_NAME).takeIf { it.isFile } ?: return null
        return runCatching { f.readText() }.getOrNull()?.takeIf { it.isNotBlank() }
    }

    fun clear(ctx: Context) {
        File(ctx.filesDir, FILE_NAME).delete()
    }
}
