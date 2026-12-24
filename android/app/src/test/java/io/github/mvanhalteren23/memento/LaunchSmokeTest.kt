package io.github.mvanhalteren23.memento

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import androidx.test.core.app.ApplicationProvider
import com.google.androidbrowserhelper.trusted.LauncherActivity
import io.github.mvanhalteren23.memento.messages.MessageListener
import io.github.mvanhalteren23.memento.ui.MessagesIntroActivity
import io.github.mvanhalteren23.memento.ui.PhoneSettingsActivity
import io.github.mvanhalteren23.memento.widget.MementoWidgetReceiver
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import androidx.work.Configuration
import androidx.work.testing.SynchronousExecutor
import androidx.work.testing.WorkManagerTestInitHelper
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File

/**
 * Starts every entry point of the app in Robolectric (the real merged manifest and resources,
 * Chrome absent), so a crash on launch shows up in CI instead of on the phone.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36, 37])
class LaunchSmokeTest {
    private val app: Application get() = ApplicationProvider.getApplicationContext()

    // On a phone androidx.startup initialises WorkManager; Robolectric doesn't run startup providers.
    @Before fun workManager() {
        SecureStore.testToken = null
        WorkManagerTestInitHelper.initializeTestWorkManager(app, Configuration.Builder().setExecutor(SynchronousExecutor()).build())
    }

    @Test fun applicationIsMementoAppWithCrashCapture() {
        assertTrue(app is MementoApp)
        assertNotNull(Thread.getDefaultUncaughtExceptionHandler())
    }

    /**
     * The v1.0.1 launch crash: android-browser-helper saves the splash image to
     * files/twa_splash/splash_image.png and shares it via our FileProvider. With a FileProvider
     * root that didn't cover that folder, getUriForFile threw IllegalArgumentException on a
     * background thread, which kills the app.
     */
    @Test fun splashImageCanBeSharedThroughTheFileProvider() {
        val splash = File(File(app.filesDir, "twa_splash").apply { mkdirs() }, "splash_image.png").apply { writeBytes(byteArrayOf(1)) }
        val uri = FileProvider.getUriForFile(app, "${app.packageName}.fileprovider", splash)
        assertEquals("content", uri.scheme)
        // ...and the mechanism behind the crash: a file outside every configured root throws.
        val outside = File(File(app.filesDir, "shared-elsewhere").apply { mkdirs() }, "x.png").apply { writeBytes(byteArrayOf(1)) }
        try {
            FileProvider.getUriForFile(app, "${app.packageName}.fileprovider", outside)
            fail("expected IllegalArgumentException")
        } catch (e: IllegalArgumentException) {
            // expected
        }
    }

    /**
     * The v1.0.1 launch crash (seen on the CI emulator): LauncherActivity.launchTwa() calls
     * ManageDataLauncherActivity.addSiteSettingsShortcut(), which toggles that component. Android
     * throws if the component isn't in the manifest. Robolectric doesn't check that when toggling,
     * so check the manifest directly for every android-browser-helper component the library uses.
     */
    @Test fun everyAndroidBrowserHelperComponentItUsesIsDeclared() {
        val pm = app.packageManager
        for (cls in listOf(
            "com.google.androidbrowserhelper.trusted.LauncherActivity",
            "com.google.androidbrowserhelper.trusted.ManageDataLauncherActivity",
            "com.google.androidbrowserhelper.trusted.FocusActivity",
            "com.google.androidbrowserhelper.trusted.WebViewFallbackActivity",
            "com.google.androidbrowserhelper.trusted.NotificationPermissionRequestActivity",
        )) {
            pm.getActivityInfo(android.content.ComponentName(app.packageName, cls), 0) // throws NameNotFoundException if missing
        }
        pm.getServiceInfo(android.content.ComponentName(app.packageName, "com.google.androidbrowserhelper.trusted.DelegationService"), 0)
        com.google.androidbrowserhelper.trusted.ManageDataLauncherActivity.addSiteSettingsShortcut(app, null)
    }

    @Test fun launcherHandsOverToTheTwaWhenThereIsNoCrash() {
        CrashReport.clear(app)
        val a = Robolectric.buildActivity(StartActivity::class.java).setup().get()
        val next = shadowOf(app).nextStartedActivity
        assertEquals(LauncherActivity::class.java.name, next.component?.className)
        assertTrue(a.isFinishing)
    }

    @Test fun launcherShowsTheLastCrashThenDismissOpensTheTwa() {
        File(app.filesDir, CrashReport.FILE_NAME).writeText("Memento crash report\njava.lang.IllegalStateException: boom")
        val a = Robolectric.buildActivity(StartActivity::class.java).setup().get()
        assertNull(shadowOf(app).nextStartedActivity) // waits for Matt
        val dismiss = findButton(a.window.decorView, "Dismiss")!!
        dismiss.performClick()
        assertNull(CrashReport.pending(app))
        assertEquals(LauncherActivity::class.java.name, shadowOf(app).nextStartedActivity.component?.className)
    }

    @Test fun crashHandlerSavesAReportAndCallsTheSystemHandler() {
        val dir = File(app.filesDir, "crash-test").apply { mkdirs() }
        var passedOn = false
        val h = CrashReport.handler(dir) { _, _ -> passedOn = true }
        h.uncaughtException(Thread.currentThread(), IllegalArgumentException("Failed to find configured root"))
        val text = File(dir, CrashReport.FILE_NAME).readText()
        assertTrue(text, text.contains("IllegalArgumentException: Failed to find configured root"))
        assertTrue(text.contains("App: ") && text.contains("Android: ") && text.contains("Device: "))
        assertTrue(passedOn)
    }

    @Test fun twaLauncherActivityStartsWithoutChrome() {
        // No browser installed: android-browser-helper falls back (Custom Tabs, then the system); it must not crash.
        Robolectric.buildActivity(LauncherActivity::class.java, Intent(app, LauncherActivity::class.java)).setup()
    }

    @Test fun captureActivityOpensForTypingAndSavesSharedText() {
        Robolectric.buildActivity(CaptureActivity::class.java, Intent(app, CaptureActivity::class.java).putExtra(CaptureActivity.EXTRA_TYPE, true)).setup()
        Robolectric.buildActivity(CaptureActivity::class.java, Intent(app, CaptureActivity::class.java)).setup()
        assertNull(shadowOf(app).nextStartedActivity) // the keyboard opens, not the voice box…
        Prefs(app).autoListen = true
        Robolectric.buildActivity(CaptureActivity::class.java, Intent(app, CaptureActivity::class.java)).setup() // …unless switched on
        Prefs(app).autoListen = false
        val share = Intent(Intent.ACTION_SEND).setClass(app, CaptureActivity::class.java).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Book the dentist")
        val a = Robolectric.buildActivity(CaptureActivity::class.java, share).setup().get()
        assertTrue(a.isFinishing)
        assertTrue(Payloads.decodeCaptures(Prefs(app).captureQueue).any { it.text == "Book the dentist" && it.source == "share" })
    }

    @Test fun unsavedTextIsThereNextTime() {
        val first = Robolectric.buildActivity(CaptureActivity::class.java, Intent(app, CaptureActivity::class.java)).setup()
        findEdit(first.get().window.decorView)!!.setText("half a thought")
        first.pause().stop().destroy()
        val again = Robolectric.buildActivity(CaptureActivity::class.java, Intent(app, CaptureActivity::class.java)).setup()
        assertEquals("half a thought", findEdit(again.get().window.decorView)!!.text.toString())
        findButton(again.get().window.decorView, "Save")!!.performClick()
        again.pause().stop()
        assertNull(Prefs(app).captureDraft)
        assertTrue(Payloads.decodeCaptures(Prefs(app).captureQueue).any { it.text == "half a thought" })
    }

    @Test fun placeReminderShowsOnceThenDoneStopsIt() {
        val prefs = Prefs(app)
        prefs.placesOn = true
        prefs.places = """{"places":[{"id":"p1","name":"Costco","lat":49.7,"lng":-123.1,"radiusM":150,"items":[{"id":"i1","title":"Dog food","trigger":"arrive"}]}]}"""
        val nm = app.getSystemService(android.app.NotificationManager::class.java)
        assertEquals(emptyList<String>(), Geofences.fire(app, "p1", leaving = true))
        assertEquals(listOf("i1"), Geofences.fire(app, "p1", leaving = false))
        assertEquals(emptyList<String>(), Geofences.fire(app, "p1", leaving = false)) // edge wobble
        val n = shadowOf(nm).allNotifications.single()
        assertEquals("Dog food", n.extras.getCharSequence(android.app.Notification.EXTRA_TITLE).toString())
        assertEquals(listOf("Done", "Next visit"), n.actions.map { it.title.toString() })
        PlaceActionReceiver().onReceive(app, Intent(PlaceActionReceiver.DONE).putExtra("tag", "place-p1").putExtra("itemId", "i1"))
        assertEquals(0, shadowOf(nm).allNotifications.size)
        assertEquals(emptyList<Places.Place>(), Geofences.stored(app))
        assertTrue(Payloads.decodeReports(prefs.reportQueue).any { it.path == "/api/items/i1/done" })
    }

    @Test fun restartAndUpdateDontCrash() {
        Prefs(app).placesOn = true
        BootReceiver().onReceive(app, Intent(Intent.ACTION_BOOT_COMPLETED))
        GeofenceReceiver().onReceive(app, Intent(app, GeofenceReceiver::class.java))
    }

    @Test fun reconnectingKeepsTheTimeReadingWasTurnedOn() {
        val prefs = Prefs(app)
        val hourAgo = System.currentTimeMillis() - 3_600_000
        prefs.listenerConnectedAt = hourAgo
        Robolectric.setupService(MessageListener::class.java).onListenerConnected()
        assertEquals(hourAgo, prefs.listenerConnectedAt)
    }

    private fun findEdit(v: android.view.View): android.widget.EditText? {
        if (v is android.widget.EditText) return v
        if (v is android.view.ViewGroup) for (i in 0 until v.childCount) findEdit(v.getChildAt(i))?.let { return it }
        return null
    }

    @Test fun linkActivityRejectsBadLinksWithoutCrashing() {
        Robolectric.buildActivity(LinkActivity::class.java, Intent(Intent.ACTION_VIEW, Uri.parse("memento://link?token=nope")).setClass(app, LinkActivity::class.java)).setup()
        Robolectric.buildActivity(LinkActivity::class.java, Intent(app, LinkActivity::class.java)).setup()
    }

    @Test fun settingsScreensOpen() {
        Robolectric.buildActivity(PhoneSettingsActivity::class.java).setup()
        Prefs(app).linkedName = "Matt"
        Prefs(app).role = "owner"
        SecureStore.testToken = "mdt1_" + "A".repeat(43)
        Prefs(app).startReadingNow()
        Prefs(app).placesOn = true
        Prefs(app).noteFound("whatsapp", 2)
        Prefs(app).noteSkipped("group chat")
        Prefs(app).noteUpload(2, "sent")
        assertEquals(Prefs.Stats(2, 1, 2), Prefs(app).stats())
        val screen = allText(Robolectric.buildActivity(PhoneSettingsActivity::class.java).setup().get().window.decorView)
        for (t in listOf("Connected as Matt", "Read messages", "Place reminders", "Allow location", "Zepp")) assertTrue("$t missing in: $screen", screen.contains(t))
        SecureStore.testToken = null
        Robolectric.buildActivity(MessagesIntroActivity::class.java).setup()
    }

    @Test fun servicesAndReceiverCanBeCreated() {
        Robolectric.setupService(CaptureTileService::class.java)
        val listener = Robolectric.setupService(MessageListener::class.java)
        listener.onListenerConnected()
        assertTrue(Prefs(app).listenerConnectedAt <= System.currentTimeMillis())
        MementoWidgetReceiver()
    }

    private fun allText(v: android.view.View): String = when (v) {
        is android.widget.TextView -> v.text.toString() + "\n"
        is android.view.ViewGroup -> (0 until v.childCount).joinToString("") { allText(v.getChildAt(it)) }
        else -> ""
    }

    private fun findButton(v: android.view.View, label: String): android.widget.Button? {
        if (v is android.widget.Button && v.text.toString() == label) return v
        if (v is android.view.ViewGroup) for (i in 0 until v.childCount) findButton(v.getChildAt(i), label)?.let { return it }
        return null
    }
}
