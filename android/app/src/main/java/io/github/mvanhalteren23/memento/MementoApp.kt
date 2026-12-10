package io.github.mvanhalteren23.memento

import android.app.Application
import android.content.Context

class MementoApp : Application() {
    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        // Earliest point in the process: before androidx.startup (WorkManager, Glance) and any provider.
        CrashReport.install(base)
    }
}
