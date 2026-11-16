package com.paperbridge.android

import android.app.Activity
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowInsets
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.google.firebase.Firebase
import com.google.firebase.FirebaseApp
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.ai
import com.google.firebase.ai.ondevice.DownloadStatus
import com.google.firebase.ai.ondevice.FirebaseAIOnDevice
import com.google.firebase.ai.ondevice.OnDeviceModelStatus
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.content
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

@OptIn(PublicPreviewAPI::class)
@Suppress("DEPRECATION")
class DiagnosticActivity : Activity() {
    private lateinit var modelStatus: TextView
    private lateinit var downloadProgress: TextView
    private lateinit var result: TextView
    private lateinit var checkButton: Button
    private lateinit var downloadButton: Button
    private lateinit var textButton: Button
    private lateinit var imageButton: Button

    private var configured = false
    private var status: OnDeviceModelStatus? = null
    private var foreground: CoroutineScope? = null
    private var busy = false
    private var requestPending = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        configured = FirebaseApp.initializeApp(this) != null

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

        column.addText("PaperBridge · 已启动").textSize = 22f
        modelStatus = column.addText(if (configured) "等待检查模型" else "Firebase 尚未配置")
        downloadProgress = column.addText("")
        checkButton = column.addButton("检查模型", ::checkModel)
        downloadButton = column.addButton("下载模型", ::downloadModel)
        textButton = column.addButton("文本测试") { testModel(withImage = false) }
        imageButton = column.addButton("图片测试") { testModel(withImage = true) }
        result = column.addText("最近一次推理：尚未运行")
        column.addView(EditText(this).apply {
            id = R.id.manual_input
            hint = "手动输入"
            minLines = 2
        })
        updateButtons()
    }

    override fun onResume() {
        super.onResume()
        foreground = CoroutineScope(Dispatchers.Main.immediate)
        if (configured) checkModel()
    }

    override fun onPause() {
        foreground?.cancel()
        foreground = null
        if (requestPending) result.text = "已离开前台，本次推理已中止。返回后可重新运行。"
        requestPending = false
        busy = false
        updateButtons()
        super.onPause()
    }

    private fun updateButtons() {
        val canUseModel = configured && foreground != null && !busy
        checkButton.isEnabled = canUseModel
        downloadButton.isEnabled = canUseModel && status == OnDeviceModelStatus.DOWNLOADABLE
        textButton.isEnabled = canUseModel && status == OnDeviceModelStatus.AVAILABLE
        imageButton.isEnabled = textButton.isEnabled
    }

    private fun checkModel() = runOperation(modelStatus) { refreshModelStatus() }

    private suspend fun refreshModelStatus() {
        status = null
        modelStatus.text = "正在检查模型…"
        val currentStatus = withTimeout(20_000) { FirebaseAIOnDevice.checkStatus() }
        currentCoroutineContext().ensureActive()
        status = currentStatus
        modelStatus.text = when (currentStatus) {
            OnDeviceModelStatus.UNAVAILABLE -> "UNAVAILABLE · 本机暂无法使用端侧 AI，可手动继续"
            OnDeviceModelStatus.DOWNLOADABLE -> "DOWNLOADABLE · 可下载模型"
            OnDeviceModelStatus.DOWNLOADING -> "DOWNLOADING · 模型正在下载，可稍后重新检查"
            OnDeviceModelStatus.AVAILABLE -> "AVAILABLE · 模型已就绪"
            else -> "模型状态未知，可重新检查或手动继续"
        }
    }

    private fun downloadModel() = runOperation(downloadProgress) {
        downloadProgress.text = "正在启动模型下载…"
        FirebaseAIOnDevice.download().collect { progress ->
            currentCoroutineContext().ensureActive()
            downloadProgress.text = when (progress) {
                is DownloadStatus.DownloadStarted -> "开始下载 · 共 ${progress.bytesToDownload} 字节"
                is DownloadStatus.DownloadInProgress -> "已下载 ${progress.totalBytesDownloaded} 字节"
                is DownloadStatus.DownloadCompleted -> "模型下载完成"
                is DownloadStatus.DownloadFailed -> "模型下载失败（${progress.exception.javaClass.simpleName}），可手动继续"
                else -> "模型下载状态未知"
            }
        }
        refreshModelStatus()
    }

    private fun testModel(withImage: Boolean) = runOperation(result) {
        requestPending = true
        val label = if (withImage) "图片" else "文本"
        result.text = "正在运行${label}测试…"
        val startedAt = SystemClock.elapsedRealtime()
        val response = withTimeout(60_000) {
            val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = "",
                onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_ON_DEVICE),
            )
            if (withImage) {
                val bitmap = BitmapFactory.decodeResource(resources, R.drawable.red_circle)
                model.generateContent(content {
                    image(bitmap)
                    text("What color is the circle? Return only the color.")
                })
            } else {
                model.generateContent("Extract the city name: The meeting is in Paris. Return only the city name.")
            }
        }
        currentCoroutineContext().ensureActive()
        val output = response.text?.trim().orEmpty()
        val expected = if (withImage) "red" else "Paris"
        val correct = output.trimEnd('.', '!').equals(expected, ignoreCase = true)
        val local = response.inferenceSource == InferenceSource.ON_DEVICE
        val outcome = when {
            !local -> "推理来源未通过核验"
            !correct -> "输出与预期 $expected 不符"
            else -> "通过"
        }
        val source = if (local) "ON_DEVICE" else response.inferenceSource.toString()
        val version = response.modelVersion?.takeIf { it.isNotBlank() } ?: "未能读取"
        val elapsed = SystemClock.elapsedRealtime() - startedAt
        result.text = "${label}测试 · $outcome\n来源 $source · ${elapsed} ms\n模型 $version\n输出 ${output.ifEmpty { "空" }}"
    }

    private fun runOperation(errorView: TextView, block: suspend () -> Unit) {
        val scope = foreground ?: return
        if (busy || !configured) return
        busy = true
        updateButtons()
        scope.launch {
            try {
                block()
            } catch (error: TimeoutCancellationException) {
                currentCoroutineContext().ensureActive()
                errorView.text = "操作超时，可手动继续或重试。"
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                currentCoroutineContext().ensureActive()
                errorView.text = "操作失败（${error.javaClass.simpleName}），可手动继续或重试。"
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
