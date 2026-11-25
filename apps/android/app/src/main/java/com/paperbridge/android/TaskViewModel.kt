package com.paperbridge.android

import androidx.annotation.StringRes
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

internal enum class TaskPage(@StringRes val label: Int) {
    TASK(R.string.start), MEMORY(R.string.saved_info), SETTINGS(R.string.settings),
}

internal enum class TaskPhase { IDLE, RUNNING, FINISHED, CANCELLED, INTERRUPTED }

internal enum class Outcome { success, needs_user, unavailable, rejected }

internal enum class ErrorCode { INVALID_INPUT, UNAVAILABLE, REJECTED, STALE, CONFLICT, STORAGE_FAILED }

internal data class TaskResult(
    val outcome: Outcome,
    val code: ErrorCode?,
    val message: String,
    val suggestion: String? = null,
    val source: ModelSource? = null,
    val elapsedMs: Long? = null,
    val modelVersion: String? = null,
)

internal data class TaskUiState(
    val page: TaskPage,
    val capability: ModelStatus,
    val input: String = "",
    val draft: String = "",
    val phase: TaskPhase = TaskPhase.IDLE,
    val result: TaskResult? = null,
    val foreground: Boolean = false,
    val sdkBusy: Boolean = false,
    val checkingOrDownloading: Boolean = false,
    val manualTask: ManualTask? = null,
    val downloadProgress: String? = null,
) {
    val canCheck: Boolean
        get() = foreground && capability != ModelStatus.NOT_CONFIGURED && !checkingOrDownloading && !sdkBusy

    val canStart: Boolean
        get() = foreground && capability == ModelStatus.READY && !checkingOrDownloading && !sdkBusy
}

internal data class ManualTask(val id: String, val facts: List<Fact> = emptyList())

internal class TaskViewModel(
    private val savedState: SavedStateHandle,
    private val adapter: LocalModelAdapter,
) : ViewModel() {
    private var capabilityJob: Job? = null
    private var requestJob: Job? = null
    private var deadlineJob: Job? = null
    private var nextRunId = 0L
    private var activeRunId: Long? = null
    private var refreshAfterRequest = false

    private val mutableState = MutableStateFlow(
        TaskUiState(
            page = TaskPage.entries.firstOrNull { it.name == savedState.get<String>(PAGE) } ?: TaskPage.TASK,
            capability = if (adapter.configured) ModelStatus.NOT_CHECKED else ModelStatus.NOT_CONFIGURED,
            phase = if (savedState.get<Boolean>(INTERRUPTION_PENDING) == true) TaskPhase.INTERRUPTED else TaskPhase.IDLE,
        ),
    )
    val state = mutableState.asStateFlow()

    fun select(page: TaskPage) {
        savedState[PAGE] = page.name
        mutableState.update { it.copy(page = page) }
    }

    fun editInput(text: String) = mutableState.update {
        when (it.phase) {
            TaskPhase.RUNNING -> it
            TaskPhase.FINISHED -> it.copy(input = text, phase = TaskPhase.IDLE, result = null)
            else -> it.copy(input = text)
        }
    }

    fun editDraft(text: String) = mutableState.update { it.copy(draft = text) }

    fun beginManualTask() {
        val task = ManualTask(UUID.randomUUID().toString())
        mutableState.update { it.copy(manualTask = task) }
    }

    fun endManualTask() = mutableState.update { it.copy(manualTask = null) }

    fun addManualFact(taskId: String, fact: Fact): Boolean = addManualFacts(taskId, listOf(fact))

    fun addManualFacts(taskId: String, facts: List<Fact>): Boolean {
        val state = mutableState.value
        val task = state.manualTask ?: return false
        if (!state.foreground || task.id != taskId) return false
        return mutableState.compareAndSet(state, state.copy(manualTask = task.copy(facts = task.facts + facts)))
    }

    fun enterForeground() {
        mutableState.update { it.copy(foreground = true) }
        refreshAfterRequest = state.value.sdkBusy
        checkModel()
    }

    fun leaveForeground() {
        refreshAfterRequest = false
        if (activeRunId != null) stopRun(TaskPhase.INTERRUPTED)
        capabilityJob?.cancel()
        capabilityJob = null
        mutableState.update { it.copy(foreground = false, checkingOrDownloading = false, manualTask = null) }
    }

    fun checkModel() {
        if (!state.value.canCheck) return
        inspectModel()
    }

    fun downloadModel() {
        if (!state.value.canCheck || state.value.capability != ModelStatus.DOWNLOADABLE) return
        inspectModel(download = true)
    }

    private fun inspectModel(download: Boolean = false) {
        mutableState.update {
            it.copy(
                checkingOrDownloading = true,
                capability = if (download) ModelStatus.DOWNLOADING else ModelStatus.CHECKING,
                downloadProgress = null,
            )
        }
        capabilityJob = viewModelScope.launch {
            try {
                if (download) {
                    adapter.download { progress ->
                        mutableState.update { it.copy(downloadProgress = progress) }
                    }
                }
                val status = withTimeoutOrNull(CHECK_TIMEOUT_MS) { adapter.check() } ?: ModelStatus.CHECK_FAILED
                currentCoroutineContext().ensureActive()
                mutableState.update { it.copy(capability = status) }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                currentCoroutineContext().ensureActive()
                mutableState.update {
                    it.copy(
                        capability = ModelStatus.CHECK_FAILED,
                        downloadProgress = if (download) "Download failed. Check again or continue by hand." else null,
                    )
                }
            } finally {
                if (currentCoroutineContext().isActive) {
                    mutableState.update { it.copy(checkingOrDownloading = false) }
                }
            }
        }
    }

    fun start() {
        val before = state.value
        if (before.sdkBusy || before.phase == TaskPhase.RUNNING) return
        val input = before.input.trim()
        if (input.isEmpty() || input.length > MAX_INPUT_LENGTH) {
            showResult(TaskResult(Outcome.needs_user, ErrorCode.INVALID_INPUT, "Enter 1 to ${MAX_INPUT_LENGTH} characters."))
            return
        }
        if (!before.canStart) {
            showResult(unavailable("Automatic suggestions aren’t ready. Check Settings or continue by hand."))
            return
        }

        val runId = ++nextRunId
        activeRunId = runId
        savedState[INTERRUPTION_PENDING] = true
        mutableState.update { it.copy(phase = TaskPhase.RUNNING, result = null, sdkBusy = true, manualTask = null) }

        val request = viewModelScope.launch(start = CoroutineStart.LAZY) {
            val result = try {
                validateLocation(input, adapter.extractLocation(input))
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                unavailable("Automatic suggestions failed. Try again or continue by hand.")
            }
            currentCoroutineContext().ensureActive()
            if (activeRunId == runId && state.value.foreground) showResult(result)
        }
        requestJob = request
        request.invokeOnCompletion {
            viewModelScope.launch {
                if (requestJob === request) {
                    requestJob = null
                    mutableState.update { it.copy(sdkBusy = false) }
                    if (refreshAfterRequest) {
                        refreshAfterRequest = false
                        checkModel()
                    }
                }
            }
        }
        deadlineJob = viewModelScope.launch {
            delay(INFERENCE_TIMEOUT_MS)
            if (activeRunId == runId) {
                showResult(unavailable("Automatic suggestions timed out. Try again or continue by hand."))
                request.cancel()
            }
        }
        request.start()
    }

    fun cancel() {
        if (activeRunId != null) stopRun(TaskPhase.CANCELLED)
    }

    private fun stopRun(phase: TaskPhase) {
        invalidateRun(interrupted = phase == TaskPhase.INTERRUPTED)
        mutableState.update { it.copy(phase = phase, result = null) }
        requestJob?.cancel()
    }

    private fun showResult(result: TaskResult) {
        invalidateRun(interrupted = false)
        mutableState.update { it.copy(phase = TaskPhase.FINISHED, result = result) }
    }

    private fun invalidateRun(interrupted: Boolean) {
        activeRunId = null
        savedState[INTERRUPTION_PENDING] = interrupted
        deadlineJob?.cancel()
        deadlineJob = null
    }

    private companion object {
        const val PAGE = "task_page"
        const val INTERRUPTION_PENDING = "task_interruption_pending"
        const val MAX_INPUT_LENGTH = 500
    }
}

internal const val CHECK_TIMEOUT_MS = 20_000L
internal const val INFERENCE_TIMEOUT_MS = 60_000L

private fun unavailable(message: String) = TaskResult(Outcome.unavailable, ErrorCode.UNAVAILABLE, message)

private const val WORD_CHAR = """[\p{L}\p{M}\p{N}]"""
private const val PLACE_WORD = """$WORD_CHAR+(?:[.'’\-]$WORD_CHAR+)*"""
private val placeFormat = Regex("""$PLACE_WORD(?:\.? $PLACE_WORD){0,5}""")
private val listSeparator = Regex(" (and|or) ", RegexOption.IGNORE_CASE)

private fun validateLocation(input: String, response: LocalModelResponse): TaskResult {
    if (response.source != ModelSource.ON_DEVICE) {
        return TaskResult(Outcome.rejected, ErrorCode.REJECTED, "The result could not be verified. You can continue by hand.")
    }
    val output = response.text?.trim()?.removeSuffix(".").orEmpty()
    if (
        output.length in 1..80 && placeFormat.matches(output) &&
        output.any(Char::isLetter) && !listSeparator.containsMatchIn(output)
    ) {
        val quoted = Regex("""(?<!$WORD_CHAR)${Regex.escape(output)}(?!$WORD_CHAR)""")
        if (quoted.containsMatchIn(input)) {
            return TaskResult(
                Outcome.success,
                null,
                "Suggestion to review",
                output,
                response.source,
                response.elapsedMs,
                response.modelVersion,
            )
        }
    }
    return TaskResult(Outcome.needs_user, null, "No single place could be verified in the text. You can continue by hand.")
}
