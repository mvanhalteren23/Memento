# Memento for Android

Install steps, the Amazfit/Zepp setup and the one-time release-key steps are in the main
[README](../README.md#7-android-app-pixel). This file is for building and changing the app.

## What's in here

| | |
|---|---|
| `StartActivity`, `MementoApp`, `CrashReport` | The launcher icon. `MementoApp` saves any crash (versions, device model, stack trace; never uploaded) from the very start of the process; `StartActivity` shows it with Copy details / Dismiss on the next launch, otherwise it goes straight to the TWA. |
| Main UI | `com.google.androidbrowserhelper.trusted.LauncherActivity`: the web app in a Trusted Web Activity, with notification delegation (`DelegationService`), so web-push reminders and their Done / Snooze buttons show as this app. If `/.well-known/assetlinks.json` doesn't verify, Chrome still opens it with a small address bar. |
| `LinkActivity` | `memento://link?token=…` from web Settings → Connect Android app. Checks the token with `/api/android/me`, then keeps it in `SecureStore` (AES-GCM, key in the Android Keystore; backups off). The server address is fixed at build time, never taken from a link. |
| `CaptureActivity` | A text box with the keyboard up (its own 🎤 keeps listening through pauses), "Speak" (`RecognizerIntent`), Share → Memento. Unsaved text is kept for next time. Queued, then sent to `/api/captures` with a client id (server dedupes). |
| `CaptureTileService`, `widget/` | Quick Settings tile; Glance widget (capture + Today focus). "Memento Capture" launcher alias for Pixel Quick Tap. |
| `messages/` | `NotificationListenerService` for Google Messages, WhatsApp, WhatsApp Business. `MessageRules` (pure, unit-tested) skips groups, own messages, old messages, duplicates, codes, bank / 2FA alerts, short codes and media placeholders before anything is queued. |
| `messages/WatchRules` | "todo: …" / "memento: …" in a Zepp notification becomes a capture. Only Zepp, only with the prefix. |
| `Places`, `Geofences` | Place reminders: `GET /api/android/places` → Play services geofences → a local notification (works offline). No location is read, stored or sent. Put back after a restart or update. |
| `Sync.kt`, `Work.kt` | WorkManager: captures send when online; texts are batched (Naomi ~2 min, others ~20 min); the widget refresh runs at most every 30 min and only when useful (see the database-hours section of the main README). |

## Build

Needs JDK 17+ (CI uses 21) and the Android SDK (platform 37, build-tools 37.0.0).

```bash
cd android
./gradlew testDebugUnitTest   # JVM unit tests (filters, dedupe, parsing) + Robolectric launch smoke tests
./gradlew assembleDebug       # app/build/outputs/apk/debug/app-debug.apk
```

`MEMENTO_URL` (env) overrides the server address at build time. Release signing reads
`MEMENTO_KEYSTORE_PATH`, `MEMENTO_KEYSTORE_PASSWORD`, `MEMENTO_KEY_ALIAS`, `MEMENTO_KEY_PASSWORD`.

## CI

`.github/workflows/android.yml` runs on any push that changes `android/**` (or by hand). It runs
the unit and Robolectric tests, builds the APK, opens it on an Android 16 emulator with Chrome
(`ci/launch-test.sh`: fails on a crash, uploads logcat and screenshots; the previous release is
opened first and the new APK installed over it), then attaches it to a new GitHub Release (`android-v1.0.<run>`;
pre-release when not on `main`). With the four `MEMENTO_*` secrets set it is release-signed;
otherwise it's debug-signed and named `…-DEBUG-SIGNED.apk`. The run summary and the release
notes show the signing certificate's SHA-256 for `ANDROID_CERT_SHA256`.
