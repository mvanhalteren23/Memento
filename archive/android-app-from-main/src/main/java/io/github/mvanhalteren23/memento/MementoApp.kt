package io.github.mvanhalteren23.memento

import android.app.Application
import android.content.Context

class MementoApp : Application() {
    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        CrashReport.install(base)
    }

    override fun onCreate() {
        super.onCreate()
        Notifications.ensureChannels(this)
        if (Prefs(this).persistentCaptureBarOn) {
            Notifications.showPersistentCaptureBar(this)
        }
    }
}
