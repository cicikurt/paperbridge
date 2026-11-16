plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

if (file("google-services.json").isFile) {
    apply(plugin = "com.google.gms.google-services")
}

val pb008 = providers.gradleProperty("pb008").isPresent
val pb008TrustRes = providers.gradleProperty("pb008TrustRes")

android {
    namespace = "com.paperbridge.android"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.paperbridge.android"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    if (pb008) {
        buildTypes.create("pb008") {
            initWith(buildTypes.getByName("debug"))
            matchingFallbacks += "debug"
            applicationIdSuffix = ".pb008"
        }
        pb008TrustRes.orNull?.let { sourceSets.getByName("pb008").res.setSrcDirs(listOf(file(it))) }
    }
}

kotlin {
    jvmToolchain(17)
}

if (pb008) {
    configurations.getByName("pb008Implementation").extendsFrom(configurations.getByName("debugImplementation"))
}

dependencies {
    implementation("com.google.firebase:firebase-ai:18.2.0")
    implementation("com.google.firebase:firebase-ai-ondevice:16.0.0-beta08")
    implementation("com.google.firebase:firebase-ai-ondevice-interop:16.0.0-beta08")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    debugImplementation("com.google.firebase:firebase-appcheck-debug:20.1.0")
}
