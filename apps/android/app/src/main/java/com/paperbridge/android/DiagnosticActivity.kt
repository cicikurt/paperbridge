package com.paperbridge.android

import android.app.Activity
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

class DiagnosticActivity : Activity() {
    private val adapter by lazy { FirebaseLocalModelAdapter(this) }
    private lateinit var modelStatus: TextView
    private lateinit var downloadProgress: TextView
    private lateinit var result: TextView
    private lateinit var checkButton: Button
    private lateinit var downloadButton: Button
    private lateinit var textButton: Button
    private lateinit var imageButton: Button

    private var status: ModelStatus? = null
    private var foreground: CoroutineScope? = null
    private var busy = false
    private var requestPending = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val padding = (16 * resources.displayMetrics.density).toInt()
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(padding, padding, padding, padding)
        }
        val scroll = ScrollView(this).apply { addView(column) }
        if (Build.VERSION.SDK_INT >= 30) {
            scroll.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        setContentView(scroll)

        column.addText("PaperBridge diagnostics").textSize = 22f
        modelStatus = column.addText(
            (if (adapter.configured) ModelStatus.NOT_CHECKED else ModelStatus.NOT_CONFIGURED).label,
        )
        downloadProgress = column.addText("")
        checkButton = column.addButton("Check availability", ::checkModel)
        downloadButton = column.addButton("Download model", ::downloadModel)
        textButton = column.addButton("Test text") { testModel(withImage = false) }
        imageButton = column.addButton("Test photo") { testModel(withImage = true) }
        result = column.addText("Last test · Not run yet")
        column.addView(EditText(this).apply {
            id = R.id.manual_input
            hint = "Enter by hand"
            minLines = 2
        })
        updateButtons()
    }

    override fun onResume() {
        super.onResume()
        foreground = CoroutineScope(Dispatchers.Main.immediate)
        if (adapter.configured) checkModel()
    }

    override fun onPause() {
        foreground?.cancel()
        foreground = null
        if (requestPending) result.text = "Test stopped when the app left the foreground. You can run it again."
        requestPending = false
        busy = false
        updateButtons()
        super.onPause()
    }

    private fun updateButtons() {
        val canUseModel = adapter.configured && foreground != null && !busy
        checkButton.isEnabled = canUseModel
        downloadButton.isEnabled = canUseModel && status == ModelStatus.DOWNLOADABLE
        textButton.isEnabled = canUseModel && status == ModelStatus.READY
        imageButton.isEnabled = textButton.isEnabled
    }

    private fun checkModel() = runOperation(modelStatus) { refreshModelStatus() }

    private suspend fun refreshModelStatus() {
        status = null
        modelStatus.text = ModelStatus.CHECKING.label
        val currentStatus = withTimeout(CHECK_TIMEOUT_MS) { adapter.check() }
        currentCoroutineContext().ensureActive()
        status = currentStatus
        modelStatus.text = currentStatus.label
    }

    private fun downloadModel() = runOperation(downloadProgress) {
        downloadProgress.text = "Starting model download…"
        adapter.download { downloadProgress.text = it }
        refreshModelStatus()
    }

    private fun testModel(withImage: Boolean) = runOperation(result) {
        requestPending = true
        val label = if (withImage) "Photo" else "Text"
        result.text = "Running test · $label…"
        val response = withTimeout(INFERENCE_TIMEOUT_MS) {
            if (withImage) {
                val bitmap = BitmapFactory.decodeResource(resources, R.drawable.red_circle)
                adapter.diagnoseImage(bitmap)
            } else {
                adapter.extractLocation("The meeting is in Paris.")
            }
        }
        currentCoroutineContext().ensureActive()
        val output = response.text?.trim().orEmpty()
        val expected = if (withImage) "red" else "Paris"
        val correct = output.trimEnd('.', '!').equals(expected, ignoreCase = true)
        val local = response.source == ModelSource.ON_DEVICE
        val outcome = when {
            !local -> "Source could not be verified"
            !correct -> "Expected $expected"
            else -> "Passed"
        }
        val version = response.modelVersion ?: "Unknown"
        result.text =
            "$label test · $outcome\nSource ${response.source} · ${response.elapsedMs} ms\nModel $version\nOutput ${output.ifEmpty { "Empty" }}"
    }

    private fun runOperation(errorView: TextView, block: suspend () -> Unit) {
        val scope = foreground ?: return
        if (busy || !adapter.configured) return
        busy = true
        updateButtons()
        scope.launch {
            try {
                block()
            } catch (error: TimeoutCancellationException) {
                currentCoroutineContext().ensureActive()
                errorView.text = "The operation took too long. Try again or continue by hand."
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                currentCoroutineContext().ensureActive()
                errorView.text = "Operation failed (${error.javaClass.simpleName}). Try again or continue by hand."
            } finally {
                if (currentCoroutineContext().isActive) {
                    busy = false
                    requestPending = false
                    updateButtons()
                }
            }
        }
    }

    private fun LinearLayout.addText(value: String) = TextView(context).also {
        it.text = value
        addView(it)
    }

    private fun LinearLayout.addButton(label: String, action: () -> Unit) = Button(context).also {
        it.text = label
        it.setOnClickListener { action() }
        addView(it)
    }
}
