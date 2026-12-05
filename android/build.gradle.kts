// Memento for Android. AGP 9 compiles Kotlin itself ("built-in Kotlin"); the Compose compiler
// plugin is only needed for the Glance home-screen widget.
plugins {
    id("com.android.application") version "9.5.3" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.5.0" apply false
}
