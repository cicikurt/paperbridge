package com.paperbridge.android

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.launch
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    private val repository by lazy { MemoryRepository(MemoryDatabase.open(applicationContext)) }
    private val generateDocument by lazy { documentGenerator(applicationContext) }
    private val syncModel by viewModels<SyncViewModel> {
        viewModelFactory {
            initializer {
                val sync = SyncRepository(MemoryDatabase.open(applicationContext))
                SyncViewModel(sync, syncCoordinator(sync))
            }
        }
    }
    private val model by viewModels<TaskViewModel> {
        viewModelFactory {
            initializer {
                TaskViewModel(createSavedStateHandle(), FirebaseLocalModelAdapter(applicationContext))
            }
        }
    }
    private val memoryModel by viewModels<MemoryViewModel> {
        viewModelFactory {
            initializer {
                MemoryViewModel(repository)
            }
        }
    }
    private val imageModel by viewModels<ImageImportViewModel> {
        viewModelFactory {
            initializer {
                ImageImportViewModel(
                    read = { readImportImage(applicationContext.contentResolver, it) },
                    ocr = BundledImageOcr(),
                    save = { id, facts -> repository.save(id, facts, expectedRevision = 0) },
                    generate = generateDocument,
                    repository = repository,
                )
            }
        }
    }
    private val pdfModel by viewModels<PdfViewModel> {
        viewModelFactory {
            initializer {
                check(Build.VERSION.SDK_INT >= 35)
                PdfViewModel(PdfFiles(applicationContext), repository, generateDocument)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            if (BuildConfig.PROTECTED_MEMORY) ProtectedEntry()
            else Workspace()
        }
    }

    @Composable
    private fun Workspace(showRecovery: (() -> Unit)? = null) {
        PaperBridgeScreen(model, memoryModel, imageModel, syncModel,
            if (Build.VERSION.SDK_INT >= 35) pdfModel else null, showRecovery) {
            startActivity(Intent(this, DiagnosticActivity::class.java))
        }
    }

    @Composable
    private fun ProtectedEntry() {
        var ready by remember { mutableStateOf(false) }
        var busy by remember { mutableStateOf(true) }
        var code by remember { mutableStateOf<String?>(null) }
        var recovery by remember { mutableStateOf("") }
        var message by remember { mutableStateOf("") }
        val scope = rememberCoroutineScope()
        suspend fun prepare(secret: String? = null) {
            busy = true
            try {
                code = withContext(Dispatchers.IO) { MemoryDatabase.prepare(applicationContext, secret) }
                ready = true
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (_: Exception) {
                message = "无法打开本机加密记忆。请先解锁设备。若设备密钥丢失，可输入此前保存的恢复码。"
            } finally {
                busy = false
            }
        }
        LaunchedEffect(Unit) { prepare() }
        if (ready && code == null) {
            Workspace {
                scope.launch {
                    code = withContext(Dispatchers.IO) {
                        runCatching { ProtectedMemory(applicationContext).recoveryCode() }.getOrNull()
                    }
                }
            }
            return
        }
        MaterialTheme {
            Scaffold { insets ->
                Column(Modifier.padding(insets).padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    val shown = code
                    if (shown != null) {
                        Text("保存恢复码", style = MaterialTheme.typography.titleLarge)
                        Text("请与加密资料分开保管。只有恢复码而没有加密资料时，无法找回内容。")
                        Text(shown)
                        Button(onClick = { code = null }) { Text("已保存恢复码") }
                    } else if (busy) Text("正在核对加密记忆…")
                    else {
                        Text(message)
                        OutlinedTextField(recovery, { recovery = it }, label = { Text("恢复码") },
                            singleLine = true, visualTransformation = PasswordVisualTransformation())
                        Button(onClick = {
                            val secret = recovery.trim().ifEmpty { null }
                            recovery = ""
                            scope.launch { prepare(secret) }
                        }) { Text("重试打开") }
                    }
                }
            }
        }
    }

    private companion object {
        var coordinator: SyncCoordinator? = null

        @Synchronized
        fun syncCoordinator(repository: SyncRepository): SyncCoordinator =
            coordinator ?: SyncCoordinator(repository).also { coordinator = it }
    }
}

@Composable
internal fun PaperBridgeScreen(
    model: TaskViewModel,
    memoryModel: MemoryViewModel,
    imageModel: ImageImportViewModel? = null,
    syncModel: SyncViewModel? = null,
    pdfModel: PdfViewModel? = null,
    showRecovery: (() -> Unit)? = null,
    openDiagnostics: () -> Unit,
) {
    val state by model.state.collectAsStateWithLifecycle()
    val importState = imageModel?.state?.collectAsStateWithLifecycle()?.value
    val pdfState = if (Build.VERSION.SDK_INT >= 35) pdfModel?.state?.collectAsStateWithLifecycle()?.value else null
    val pdfOpen = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (Build.VERSION.SDK_INT >= 35) pdfModel?.picked(uri)
    }
    val pdfSave = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(PDF_MIME)) { uri ->
        if (Build.VERSION.SDK_INT >= 35) pdfModel?.savedAs(uri)
    }
    val pickPdf: (PdfMode, PdfLocation?) -> Unit = { mode, location ->
        if (Build.VERSION.SDK_INT >= 35 && pdfModel?.beginPicker(mode, location) == true) {
            try {
                pdfOpen.launch(arrayOf(PDF_MIME))
            } catch (_: ActivityNotFoundException) {
                pdfModel.pickerUnavailable()
            }
        }
    }
    val verifyPdfSource: ((PdfLocation) -> Unit)? = if (pdfModel == null) null else { location ->
        model.select(TaskPage.MEMORY)
        pickPdf(PdfMode.SOURCE, location)
    }
    LifecycleResumeEffect(model) {
        model.enterForeground()
        imageModel?.enterForeground()
        syncModel?.enterForeground()
        onPauseOrDispose {
            model.leaveForeground()
            imageModel?.leaveForeground()
            syncModel?.leaveForeground()
            if (Build.VERSION.SDK_INT >= 35) pdfModel?.leaveForeground()
        }
    }
    MaterialTheme {
        Scaffold { insets ->
            Column(Modifier.fillMaxSize().padding(insets).imePadding()) {
                Text(
                    "PaperBridge",
                    style = MaterialTheme.typography.headlineSmall,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                )
                TabRow(selectedTabIndex = state.page.ordinal) {
                    for (page in TaskPage.entries) {
                        Tab(
                            selected = state.page == page,
                            onClick = { model.select(page) },
                            text = { Text(page.label) },
                        )
                    }
                }
                val scroll = key(state.page) { rememberScrollState() }
                val scope = rememberCoroutineScope()
                Column(
                    Modifier.fillMaxWidth().verticalScroll(scroll).padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    when (state.page) {
                        TaskPage.TASK -> TaskContent(state, model, verifyPdfSource)
                        TaskPage.MEMORY -> {
                            val pdfIdle = pdfState == null || pdfState.phase == PdfPhase.IDLE
                            val imageIdle = importState == null || importState.phase == ImportPhase.IDLE
                            val currentFacts = memoryModel.state.collectAsStateWithLifecycle().value.entries.map { it.fact }.toSet()
                            if (imageIdle && pdfIdle) {
                                ImportedFacts("本次图片导入已保存", importState?.savedFacts.orEmpty().filter { it in currentFacts })
                            }
                            if (Build.VERSION.SDK_INT >= 35 && pdfModel != null && pdfState != null && imageIdle) {
                                PdfContent(pdfModel, pdfState, model, state.manualTask, pickPdf, saveAs = {
                                    pdfModel.beginSaveAs()?.let { filename ->
                                        try {
                                            pdfSave.launch(filename)
                                        } catch (_: ActivityNotFoundException) {
                                            pdfModel.pickerUnavailable()
                                        }
                                    }
                                }, importedFacts = pdfState.savedFacts.filter { it in currentFacts }) { scope.launch { scroll.animateScrollTo(0) } }
                            } else if (Build.VERSION.SDK_INT < 35 && imageIdle) {
                                Text("PDF 文字和填写需要 Android 15 或更高版本。")
                            }
                            if (imageModel != null && importState != null && pdfIdle) {
                                ImageImportContent(imageModel, importState, state.manualTask, model) {
                                    scope.launch { scroll.animateScrollTo(0) }
                                }
                            }
                            if (imageIdle && (pdfIdle || pdfState.showMemory)) {
                                MemoryContent(memoryModel, state.manualTask, model::addManualFact,
                                    { model.endManualTask(); syncModel?.cancelSync() }, syncModel, verifyPdfSource)
                                Text("临时草稿", style = MaterialTheme.typography.titleLarge)
                                Text("草稿仅保留在当前运行的应用中。")
                                OutlinedTextField(
                                    value = state.draft,
                                    onValueChange = model::editDraft,
                                    label = { Text("草稿内容") },
                                    modifier = Modifier.fillMaxWidth(),
                                    minLines = 3,
                                    maxLines = 6,
                                )
                            }
                        }
                        TaskPage.SETTINGS -> {
                            if (syncModel != null) HubSettings(syncModel)
                            if (showRecovery != null) TextButton(onClick = showRecovery) { Text("查看本机恢复码") }
                            Text("端侧模型", style = MaterialTheme.typography.titleLarge)
                            Text(state.capability.label)
                            state.downloadProgress?.let { Text(it) }
                            Button(onClick = model::checkModel, enabled = state.canCheck) {
                                Text("检查模型")
                            }
                            if (state.capability == ModelStatus.DOWNLOADABLE) {
                                Button(onClick = model::downloadModel, enabled = state.canCheck) {
                                    Text("下载模型")
                                }
                            }
                            Button(onClick = openDiagnostics, enabled = !state.sdkBusy) { Text("打开模型诊断") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TaskContent(state: TaskUiState, model: TaskViewModel, verifyPdfSource: ((PdfLocation) -> Unit)?) {
    val focus = LocalFocusManager.current
    Text("从短文提取地点", style = MaterialTheme.typography.titleLarge)
    OutlinedTextField(
        value = state.input,
        onValueChange = model::editInput,
        label = { Text("任务文本") },
        modifier = Modifier.fillMaxWidth(),
        minLines = 2,
        maxLines = 4,
        readOnly = state.phase == TaskPhase.RUNNING,
    )
    Text(state.capability.label)
    when (state.phase) {
        TaskPhase.IDLE -> Text("空闲")
        TaskPhase.RUNNING -> Text("正在端侧提取…")
        TaskPhase.CANCELLED -> Text("已取消")
        TaskPhase.INTERRUPTED -> Text("已中断")
        TaskPhase.FINISHED -> state.result?.let { result ->
            Text(result.message)
            result.suggestion?.let { Text(it, style = MaterialTheme.typography.titleMedium) }
            if (result.outcome == Outcome.success) {
                Text("来源 ${result.source} · ${result.elapsedMs} ms")
                Text("模型 ${result.modelVersion ?: "未能读取"}")
            }
        }
    }
    if (state.phase == TaskPhase.RUNNING) {
        Button(onClick = model::cancel) { Text("取消") }
    } else {
        if (state.sdkBusy) Text("端侧模型正在收尾，请稍后重试。")
        Button(
            onClick = {
                focus.clearFocus()
                model.start()
            },
            enabled = state.canStart,
        ) { Text("开始端侧提取") }
    }
    Button(onClick = { model.select(TaskPage.MEMORY) }) { Text("继续手动编辑") }
    val manual = state.manualTask
    if (manual == null) {
        Button(onClick = model::beginManualTask) { Text("开始手动任务") }
    } else {
        Text("手动任务进行中", style = MaterialTheme.typography.titleMedium)
        Text("仅本次资料")
        if (manual.facts.isEmpty()) Text("尚无仅本次资料")
        var source by remember(manual.id) { mutableStateOf<Source?>(null) }
        for (fact in manual.facts) {
            Text("${fact.key.label} · ${fact.value}")
            if (fact.source.id.startsWith("image:") || fact.source.pdfLocation() != null) {
                TextButton(onClick = { source = fact.source }) { Text("来源详情") }
            }
        }
        source?.let { selected ->
            SourceDetails(selected, null, verifyPdfSource) { source = null }
        }
        Button(onClick = { model.select(TaskPage.MEMORY) }) { Text("添加仅本次资料") }
        Button(onClick = model::endManualTask) { Text("结束手动任务") }
        Button(onClick = model::endManualTask) { Text("取消手动任务") }
        Button(onClick = model::beginManualTask) { Text("开始新手动任务") }
    }
}
