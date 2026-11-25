package com.paperbridge.android

import android.content.Context
import android.os.SystemClock
import android.util.Log
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.SamplerConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private const val modelName = "Qwen3-0.6B INT4 · LiteRT-LM 0.19.1 CPU"

private val arrayContinuation = Regex("""],\s*"(?:name|email|school|major|enrollmentDate|status)"\s*:""")

private fun extractionConversation() = ConversationConfig(
    samplerConfig = SamplerConfig(topK = 1, topP = 1.0, temperature = 0.1),
    systemInstruction = Contents.of(
        "Extract only literal values stated about the person. First-person I or my is that person. " +
            "Return a JSON array of objects containing exactly key, value, and lineId. Omit missing values.",
    ),
    initialMessages = listOf(
        Message.user("""[{"lineId":0,"text":"Taylor Sample is enrolled at Sample College."}]"""),
        Message.model("""[{"key":"name","value":"Taylor Sample","lineId":0},{"key":"school","value":"Sample College","lineId":0}]"""),
        Message.user("""[{"lineId":0,"text":"My field of study is Mechanical Engineering."}]"""),
        Message.model("""[{"key":"major","value":"Mechanical Engineering","lineId":0}]"""),
    ),
)

internal fun documentGenerator(context: Context): suspend (String) -> LocalModelResponse {
    val model = context.filesDir.resolve("document-model.litertlm")
    val cacheDir = context.cacheDir.absolutePath
    val lock = Mutex()
    return { prompt ->
        withContext(Dispatchers.IO) {
            lock.withLock {
                if (!model.isFile) {
                    throw DocumentExtractionFailure("The Qwen model file is missing. Follow the development build setup to add it.")
                }
                val start = SystemClock.elapsedRealtime()
                val config = EngineConfig(modelPath = model.absolutePath, backend = Backend.CPU(), cacheDir = cacheDir)
                Engine(config).use { engine ->
                    engine.initialize()
                    currentCoroutineContext().ensureActive()
                    val loaded = SystemClock.elapsedRealtime()
                    val raw = engine.createConversation(extractionConversation()).use { conversation ->
                        conversation.sendMessage(prompt).toString().trim()
                    }
                    // Qwen can append an orphaned field after closing the array. The shared parser still validates the array and its evidence.
                    val continuation = arrayContinuation.find(raw)
                    val text = if (continuation == null) raw else raw.substring(0, continuation.range.first + 1)
                    currentCoroutineContext().ensureActive()
                    val finished = SystemClock.elapsedRealtime()
                    Log.i("PaperBridgeQwen", "source=ON_DEVICE loadMs=${loaded - start} generateMs=${finished - loaded}")
                    LocalModelResponse(text, ModelSource.ON_DEVICE, finished - start, modelName)
                }
            }
        }
    }
}
