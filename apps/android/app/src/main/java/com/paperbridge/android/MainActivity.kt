package com.paperbridge.android

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.graphics.Color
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
                message = "PaperBridge could not open your encrypted data. Unlock your device or enter your saved recovery code if the device key is lost."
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
                        Text("Save your recovery code", style = MaterialTheme.typography.titleLarge)
                        Text("Keep this code separate from your encrypted data. You need both to recover your information.")
                        Text(shown)
                        Button(onClick = { code = null }) { Text("I saved the code") }
                    } else if (busy) Text("Checking encrypted data…")
                    else {
                        Text(message)
                        OutlinedTextField(recovery, { recovery = it }, label = { Text("Recovery code") },
                            singleLine = true, visualTransformation = PasswordVisualTransformation())
                        Button(onClick = {
                            val secret = recovery.trim().ifEmpty { null }
                            recovery = ""
                            scope.launch { prepare(secret) }
                        }) { Text("Try again") }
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
    var adding by rememberSaveable { mutableStateOf(false) }
    var automaticImport by rememberSaveable { mutableStateOf(false) }
    var settingsSection by rememberSaveable { mutableStateOf("") }
    var showDraft by rememberSaveable { mutableStateOf(false) }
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
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) {
            darkColorScheme(primary = Color(0xFF9FD3BB), onPrimary = Color(0xFF103E2E))
        } else {
            lightColorScheme(
                primary = Color(0xFF225941),
                surface = Color(0xFFF7F8F6),
                background = Color(0xFFF7F8F6),
                onSurface = Color(0xFF202723),
            )
        },
    ) {
        Scaffold { insets ->
            Column(Modifier.fillMaxSize().padding(insets).imePadding()) {
                Text(
                    stringResource(R.string.app_name),
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                )
                TabRow(selectedTabIndex = state.page.ordinal) {
                    for (page in TaskPage.entries) {
                        Tab(
                            selected = state.page == page,
                            onClick = {
                                if (state.page != page) {
                                    if (page == TaskPage.MEMORY) adding = false
                                    if (page == TaskPage.SETTINGS) settingsSection = ""
                                    model.select(page)
                                }
                            },
                            text = { Text(stringResource(page.label)) },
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
                        TaskPage.TASK -> {
                            Text("Get ready to fill a form", style = MaterialTheme.typography.headlineMedium)
                            Text("Save information from a photo or PDF to use when filling forms.")
                            Button(
                                onClick = {
                                    adding = true
                                    model.select(TaskPage.MEMORY)
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(stringResource(R.string.add_information)) }
                            if (pdfModel != null && pdfState != null) {
                                OutlinedButton(
                                    onClick = {
                                        adding = false
                                        model.select(TaskPage.MEMORY)
                                        if (pdfState.phase == PdfPhase.IDLE &&
                                            (importState == null || importState.phase == ImportPhase.IDLE)
                                        ) {
                                            pickPdf(PdfMode.FILL, null)
                                        }
                                    },
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text(stringResource(R.string.fill_pdf)) }
                            }
                            ManualTaskContent(state, model, verifyPdfSource) {
                                adding = true
                                model.select(TaskPage.MEMORY)
                            }
                        }
                        TaskPage.MEMORY -> {
                            val pdfIdle = pdfState == null || pdfState.phase == PdfPhase.IDLE
                            val imageIdle = importState == null || importState.phase == ImportPhase.IDLE
                            val memoryState by memoryModel.state.collectAsStateWithLifecycle()
                            val editing = memoryState.editor != null
                            val showSavedInfo = imageIdle && (pdfIdle && !adding || pdfState?.showMemory == true)
                            val currentFacts = memoryState.entries.map { it.fact }.toSet()
                            val imageResults = importState?.savedFacts.orEmpty().filter { it in currentFacts }
                            val pdfResults = pdfState?.savedFacts.orEmpty().filter { it in currentFacts }
                            BackHandler(adding && imageIdle && pdfIdle) { adding = false }
                            if (showSavedInfo && !editing) {
                                SavedInfoHeader(showDraft, { showDraft = !showDraft }, !memoryState.busy) {
                                    memoryModel.erase { model.endManualTask(); syncModel?.cancelSync() }
                                }
                                if (showDraft) {
                                    OutlinedTextField(
                                        value = state.draft,
                                        onValueChange = model::editDraft,
                                        label = { Text("Draft text") },
                                        modifier = Modifier.fillMaxWidth(),
                                        minLines = 3,
                                        maxLines = 6,
                                    )
                                }
                            }
                            if (imageIdle && pdfIdle && !editing) {
                                if (adding) {
                                    Text(stringResource(R.string.add_information), style = MaterialTheme.typography.headlineMedium)
                                    Text("Choose a photo or PDF, or enter details yourself.")
                                } else {
                                    Button(
                                        onClick = { adding = true },
                                        modifier = Modifier.fillMaxWidth(),
                                    ) { Text(stringResource(R.string.add_information)) }
                                }
                                ImportedFacts("Saved from a photo · ${imageResults.size}", imageResults)
                                ImportedFacts("Saved from a PDF · ${pdfResults.size}", pdfResults, verifyPdfSource)
                                if ((imageResults.isNotEmpty() || pdfResults.isNotEmpty()) && pdfModel != null) {
                                    TextButton(onClick = { pickPdf(PdfMode.FILL, null) }) { Text(stringResource(R.string.fill_pdf)) }
                                }
                            }
                            if (Build.VERSION.SDK_INT >= 35 && pdfModel != null && pdfState != null && !pdfIdle && imageIdle) {
                                PdfContent(pdfModel, pdfState, model, state.manualTask, saveAs = {
                                    pdfModel.beginSaveAs()?.let { filename ->
                                        try {
                                            pdfSave.launch(filename)
                                        } catch (_: ActivityNotFoundException) {
                                            pdfModel.pickerUnavailable()
                                        }
                                    }
                                }) { scope.launch { scroll.animateScrollTo(0) } }
                            }
                            if (imageModel != null && importState != null && pdfIdle && (adding || !imageIdle)) {
                                ImageImportContent(imageModel, importState, state.manualTask, model, automaticImport) {
                                    scope.launch { scroll.animateScrollTo(0) }
                                }
                            }
                            if (adding && imageIdle && pdfIdle) {
                                if (pdfModel != null) {
                                    OutlinedButton(
                                        onClick = { pickPdf(PdfMode.IMPORT, null) },
                                        modifier = Modifier.fillMaxWidth(),
                                    ) { Text("Choose a PDF") }
                                    if (automaticImport) {
                                        TextButton(onClick = { pickPdf(PdfMode.AUTO_IMPORT, null) }) {
                                            Text("Find and save details from a PDF")
                                        }
                                    }
                                } else if (Build.VERSION.SDK_INT < 35) {
                                    Text("PDF tools require Android 15 or later.")
                                }
                                TextButton(onClick = {
                                    adding = false
                                    memoryModel.edit()
                                    scope.launch { scroll.scrollTo(0) }
                                }) { Text("Enter by hand") }
                                if (imageModel != null || pdfModel != null) {
                                    TextButton(onClick = { automaticImport = !automaticImport }) {
                                        Text(if (automaticImport) "Hide automatic import options" else "Automatic import options")
                                    }
                                }
                                TextButton(onClick = { adding = false }) { Text("Back to saved info") }
                            }
                            if (showSavedInfo) {
                                MemoryContent(memoryModel, state.manualTask, model::addManualFact, syncModel, verifyPdfSource)
                            }
                        }
                        TaskPage.SETTINGS -> {
                            when (settingsSection) {
                                "sync" -> if (syncModel != null) {
                                    BackHandler { settingsSection = "" }
                                    TextButton(onClick = { settingsSection = "" }) { Text(stringResource(R.string.back_to_settings)) }
                                    HubSettings(syncModel)
                                }
                                "model" -> {
                                    BackHandler { settingsSection = "" }
                                    TextButton(onClick = { settingsSection = "" }) { Text(stringResource(R.string.back_to_settings)) }
                                    Text(stringResource(R.string.automatic_suggestions), style = MaterialTheme.typography.headlineMedium)
                                    Text(state.capability.label)
                                    state.downloadProgress?.let { Text(it) }
                                    Button(onClick = model::checkModel, enabled = state.canCheck) {
                                        Text("Check availability")
                                    }
                                    if (state.capability == ModelStatus.DOWNLOADABLE) {
                                        Button(onClick = model::downloadModel, enabled = state.canCheck) {
                                            Text("Download model")
                                        }
                                    }
                                    TextButton(onClick = openDiagnostics, enabled = !state.sdkBusy) {
                                        Text("Open diagnostics")
                                    }
                                    TextExtraction(state, model) {
                                        adding = false
                                        showDraft = true
                                        model.select(TaskPage.MEMORY)
                                    }
                                }
                                else -> {
                                    Text(stringResource(R.string.settings), style = MaterialTheme.typography.headlineMedium)
                                    if (syncModel != null) {
                                        OutlinedButton(
                                            onClick = { settingsSection = "sync" },
                                            modifier = Modifier.fillMaxWidth(),
                                        ) { Text(stringResource(R.string.device_sync)) }
                                    }
                                    OutlinedButton(
                                        onClick = { settingsSection = "model" },
                                        modifier = Modifier.fillMaxWidth(),
                                    ) { Text(stringResource(R.string.automatic_suggestions)) }
                                    if (showRecovery != null) TextButton(onClick = showRecovery) { Text("View recovery code") }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TextExtraction(state: TaskUiState, model: TaskViewModel, openManual: () -> Unit) {
    val focus = LocalFocusManager.current
    Text("Find a place in a short text", style = MaterialTheme.typography.titleLarge)
    OutlinedTextField(
        value = state.input,
        onValueChange = model::editInput,
        label = { Text("Text to check") },
        modifier = Modifier.fillMaxWidth(),
        minLines = 2,
        maxLines = 4,
        readOnly = state.phase == TaskPhase.RUNNING,
    )
    when (state.phase) {
        TaskPhase.IDLE -> Unit
        TaskPhase.RUNNING -> Text("Checking on this device…")
        TaskPhase.CANCELLED -> Text("Cancelled")
        TaskPhase.INTERRUPTED -> Text("Interrupted")
        TaskPhase.FINISHED -> state.result?.let { result ->
            Text(result.message)
            result.suggestion?.let { Text(it, style = MaterialTheme.typography.titleMedium) }
            if (result.outcome == Outcome.success) {
                Text("Source ${result.source} · ${result.elapsedMs} ms")
                Text("Model ${result.modelVersion ?: "Unknown"}")
            }
        }
    }
    if (state.phase == TaskPhase.RUNNING) {
        Button(onClick = model::cancel) { Text("Cancel") }
    } else {
        if (state.sdkBusy) Text("Automatic suggestions are finishing. Try again in a moment.")
        Button(
            onClick = {
                focus.clearFocus()
                model.start()
            },
            enabled = state.canStart,
        ) { Text("Check text") }
    }
    TextButton(onClick = openManual) { Text("Edit by hand") }
}

@Composable
private fun ManualTaskContent(
    state: TaskUiState,
    model: TaskViewModel,
    verifyPdfSource: ((PdfLocation) -> Unit)?,
    addInformation: () -> Unit,
) {
    val manual = state.manualTask
    if (manual == null) {
        TextButton(onClick = model::beginManualTask) { Text("Start a temporary task") }
    } else {
        Text("Temporary task in progress", style = MaterialTheme.typography.titleMedium)
        Text("For this task only")
        if (manual.facts.isEmpty()) Text("Nothing added to this task yet.")
        var source by remember(manual.id) { mutableStateOf<Source?>(null) }
        for (fact in manual.facts) {
            Text("${fact.key.label} · ${fact.value}")
            if (fact.source.id.startsWith("image:") || fact.source.pdfLocation() != null) {
                TextButton(onClick = { source = fact.source }) { Text(stringResource(R.string.view_source)) }
            }
        }
        source?.let { selected ->
            SourceDetails(selected, null, verifyPdfSource) { source = null }
        }
        OutlinedButton(onClick = addInformation) { Text("Add to this task") }
        TextButton(onClick = model::endManualTask) { Text("End task") }
        TextButton(onClick = model::beginManualTask) { Text("Start a new task") }
    }
}
