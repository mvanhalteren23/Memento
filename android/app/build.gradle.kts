plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Release signing comes from CI secrets (see android/README.md). Without them the build is
// debug-signed and clearly named so.
val keystorePath: String? = System.getenv("MEMENTO_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
val ciDebugKeystore: String? = System.getenv("MEMENTO_DEBUG_KEYSTORE")?.takeIf { it.isNotBlank() && file(it).exists() }

android {
    namespace = "io.github.mvanhalteren23.memento"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.mvanhalteren23.memento"
        minSdk = 29
        targetSdk = 37
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "1.0-dev"
        val url = System.getenv("MEMENTO_URL") ?: "https://memento-matts-projects-b6f720bc.vercel.app"
        buildConfigField("String", "MEMENTO_URL", "\"$url\"")
        manifestPlaceholders["mementoHost"] = url.removePrefix("https://").removePrefix("http://").trimEnd('/')
        resValue("string", "launch_url", url)
        // Digital Asset Links, app side: "this app may open <url>". The site side is /.well-known/assetlinks.json.
        resValue(
            "string",
            "asset_statements",
            "[{\\\"relation\\\": [\\\"delegate_permission/common.handle_all_urls\\\"], " +
                "\\\"target\\\": {\\\"namespace\\\": \\\"web\\\", \\\"site\\\": \\\"$url\\\"}}]",
        )
    }

    signingConfigs {
        // CI keeps one debug key between builds (see .github/workflows/android.yml) so debug-signed
        // updates install over each other. Locally the normal ~/.android/debug.keystore is used.
        if (ciDebugKeystore != null) {
            create("ciDebug") {
                storeFile = file(ciDebugKeystore)
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("MEMENTO_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("MEMENTO_KEY_ALIAS")
                keyPassword = System.getenv("MEMENTO_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            if (ciDebugKeystore != null) signingConfig = signingConfigs.getByName("ciDebug")
        }
        release {
            isMinifyEnabled = false
            signingConfig = if (keystorePath != null) signingConfigs.getByName("release") else null
        }
    }

    buildFeatures {
        buildConfig = true
        compose = true
        resValues = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.isIncludeAndroidResources = true // Robolectric smoke tests read the real manifest and resources
        unitTests.all {
            // Robolectric downloads android-all at test time; use Google's Maven Central mirror (see settings.gradle.kts).
            it.systemProperty("robolectric.dependency.repo.url", "https://maven-central.storage-download.googleapis.com/maven2")
            it.maxHeapSize = "2g"
        }
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
    implementation("androidx.browser:browser:1.10.0")
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("androidx.activity:activity-ktx:1.13.0")
    implementation("androidx.work:work-runtime-ktx:2.12.0")
    implementation("androidx.glance:glance-appwidget:1.2.0")
    implementation("com.google.android.gms:play-services-location:21.3.0") // geofences for place reminders
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20260814")
    testImplementation("org.robolectric:robolectric:4.18.1")
    testImplementation("androidx.test:core-ktx:1.7.0")
    testImplementation("androidx.work:work-testing:2.12.0")
}
