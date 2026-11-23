plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
    id("com.google.devtools.ksp")
    id("androidx.room")
}

room {
    schemaDirectory("$projectDir/schemas")
}

if (file("google-services.json").isFile) {
    apply(plugin = "com.google.gms.google-services")
}

val pb008 = providers.gradleProperty("pb008").isPresent
val pb008TrustRes = providers.gradleProperty("pb008TrustRes")
val pb025TrustRes = providers.gradleProperty("pb025TrustRes")
val qwenDocuments = providers.gradleProperty("qwenDocuments").isPresent
val firebaseDocuments = "src/firebaseDocuments/java"

android {
    namespace = "com.paperbridge.android"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.paperbridge.android"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("boolean", "PROTECTED_MEMORY", providers.gradleProperty("pb042").isPresent.toString())
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    sourceSets.named("main") {
        resources.srcDir(rootProject.file("../../packages/contracts"))
        resources.include("schemas.json")
    }
    sourceSets.named("test") {
        resources.srcDir(rootProject.file("../../packages/test-fixtures"))
    }
    sourceSets.named("androidTest") {
        assets.srcDir("$projectDir/schemas")
    }
    sourceSets.named("debug") {
        java.srcDir(if (qwenDocuments) "src/qwenDocuments/java" else firebaseDocuments)
    }
    sourceSets.named("release") {
        java.srcDir(firebaseDocuments)
    }
    pb025TrustRes.orNull?.let { sourceSets.getByName("debug").res.srcDir(file(it)) }

    if (pb008) {
        buildTypes.create("pb008") {
            initWith(buildTypes.getByName("debug"))
            matchingFallbacks += "debug"
            applicationIdSuffix = ".pb008"
        }
        sourceSets.getByName("pb008").java.srcDir(firebaseDocuments)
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
    implementation(platform("androidx.compose:compose-bom:2025.02.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.exifinterface:exifinterface:1.4.2")
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("com.tom-roush:pdfbox-android:2.0.27.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.8.7")
    implementation("com.google.firebase:firebase-ai:18.2.0")
    implementation("com.google.firebase:firebase-ai-ondevice:16.0.0-beta08")
    implementation("com.google.firebase:firebase-ai-ondevice-interop:16.0.0-beta08")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1")
    implementation("androidx.room:room-runtime:2.8.5")
    implementation("androidx.room:room-ktx:2.8.5")
    implementation("net.zetetic:sqlcipher-android:4.17.0@aar")
    ksp("androidx.room:room-compiler:2.8.5")
    debugImplementation("com.google.firebase:firebase-appcheck-debug:20.1.0")
    if (qwenDocuments) {
        debugImplementation("com.google.ai.edge.litertlm:litertlm-android:0.19.1")
    }
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")
    androidTestImplementation(platform("androidx.compose:compose-bom:2025.02.00"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test:runner:1.6.2")
}
