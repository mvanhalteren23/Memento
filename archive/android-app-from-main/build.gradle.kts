plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "io.github.mvanhalteren23.memento"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.mvanhalteren23.memento"
        minSdk = 29
        targetSdk = 35
        versionCode = 18
        versionName = "1.1.0"

        buildConfigField("String", "MEMENTO_URL", "\"https://memento-matts-projects-b6f720bc.vercel.app\"")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("androidx.glance:glance-appwidget:1.1.1")
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
}
