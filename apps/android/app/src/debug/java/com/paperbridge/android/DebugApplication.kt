package com.paperbridge.android

import android.app.Application
import com.google.firebase.FirebaseApp
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory

class DebugApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        val firebaseApp = FirebaseApp.initializeApp(this) ?: return
        FirebaseAppCheck.getInstance(firebaseApp)
            .installAppCheckProviderFactory(DebugAppCheckProviderFactory.getInstance())
    }
}
