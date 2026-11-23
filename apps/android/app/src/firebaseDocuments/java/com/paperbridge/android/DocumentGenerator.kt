package com.paperbridge.android

import android.content.Context

internal fun documentGenerator(context: Context): suspend (String) -> LocalModelResponse =
    FirebaseLocalModelAdapter(context)::extractDocument
