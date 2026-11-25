package com.paperbridge.android

import android.net.Uri
import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import java.util.Locale
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

internal data class ImageCandidate(
    val key: FactKey,
    val excerpt: String,
    val region: ImageRegion,
    val recognized: String,
    val value: String = recognized,
    val selected: Boolean = false,
    val conflict: Boolean = false,
)

private val labels = mapOf(
    "name" to FactKey.NAME, "full name" to FactKey.NAME, "姓名" to FactKey.NAME,
    "email" to FactKey.email, "email address" to FactKey.email, "邮箱" to FactKey.email,
    "university" to FactKey.school, "school" to FactKey.school, "学校" to FactKey.school,
    "major" to FactKey.major, "专业" to FactKey.major,
    "enrollment date" to FactKey.enrollmentDate, "入学日期" to FactKey.enrollmentDate,
    "current status" to FactKey.status, "身份" to FactKey.status,
)
private val labeledLine = Regex("""^\s*([^:：]{1,40})\s*[:：]\s*(\S.*?)\s*$""")

internal fun labeledFact(text: String): Pair<FactKey, String>? {
    val (label, value) = labeledLine.matchEntire(text)?.destructured ?: return null
    val key = labels[label.trim().lowercase(Locale.ROOT)] ?: return null
    return (key to value).takeIf { value.length <= 2000 }
}

internal fun imageCandidates(width: Int, height: Int, lines: List<RecognizedLine>): List<ImageCandidate> {
    val candidates = lines.mapNotNull { (text, region) ->
        if (region?.fits(width, height) != true) return@mapNotNull null
        val (key, value) = labeledFact(text) ?: return@mapNotNull null
        ImageCandidate(key, text.trim().take(256), region, value)
    }
    if (candidates.size > 50) throw ImageImportFailure(ImportProblem.CANDIDATES)
    return candidates.map { candidate ->
        candidate.copy(conflict = candidates.any { it.key == candidate.key && it.value != candidate.value })
    }
}

internal enum class ImageScope(val label: String) { LOCAL("Save on this device"), TASK("This task only") }

internal data class ImageReview(
    val session: Long,
    val image: ImportImage,
    val candidates: List<ImageCandidate>,
    val elapsedMs: Long,
    val noteId: String = UUID.randomUUID().toString(),
    val subject: Subject? = null,
    val scope: ImageScope? = null,
    val taskId: String? = null,
    val highlighted: Int? = null,
) {
    fun confirmedFacts(extractedLocally: Boolean = false): List<Fact> {
        val owner = subject ?: throw MemoryFailure(ErrorCode.INVALID_INPUT)
        val chosen = candidates.filter { it.selected }
        if (chosen.isEmpty() || chosen.any { it.value.isBlank() || it.value.length > 2000 }) {
            throw MemoryFailure(ErrorCode.INVALID_INPUT)
        }
        return chosen.map { candidate ->
            val region = candidate.region
            val value = candidate.value.trim()
            val conflicts = chosen.any { it.key == candidate.key && it.value.trim() != value }
            val corrected = if (extractedLocally) " · Found on this device"
                else if (value != candidate.recognized) " · Value edited" else ""
            val source = Source(
                image.id,
                "${image.format} ${image.bitmap.width}×${image.bitmap.height} · " +
                    "Image area [${region.left}, ${region.top}, ${region.right}, ${region.bottom}] · " +
                    "Excerpt: ${candidate.excerpt}$corrected",
                1,
                true,
            )
            MemoryEditor(key = candidate.key, subject = owner, value = value).toFact()
                .copy(conflict = conflicts, source = source)
        }.also(MemoryContract::validateFacts)
    }
}

internal enum class ImportPhase { IDLE, PICKER, PROCESSING, REVIEW, ERROR, SAVING }

internal data class ImageImportState(
    val phase: ImportPhase = ImportPhase.IDLE,
    val review: ImageReview? = null,
    val retryImage: ImportImage? = null,
    val message: String? = null,
    val conflicts: List<ImportConflict> = emptyList(),
    val extractionEpoch: Long = 0,
    val savedFacts: List<Fact> = emptyList(),
)

internal class ImageImportViewModel(
    private val read: suspend (Uri) -> ImportImage,
    private val ocr: ImageOcr,
    private val save: suspend (String, List<Fact>) -> Unit,
    private val timeoutMs: Long = 30_000,
    private val generate: (suspend (String) -> LocalModelResponse)? = null,
    private val repository: MemoryRepository? = null,
) : ViewModel() {
    private val mutableState = MutableStateFlow(ImageImportState())
    val state = mutableState.asStateFlow()
    private var session = 0L
    private var foreground = false
    private var pendingUri: Uri? = null
    private var processing: Job? = null
    private var automatic = false

    fun beginPicker(automatic: Boolean = false): Boolean {
        if (!foreground || state.value.phase in listOf(ImportPhase.PICKER, ImportPhase.SAVING)) return false
        invalidate()
        this.automatic = automatic
        mutableState.value = ImageImportState(ImportPhase.PICKER)
        return true
    }

    fun picked(uri: Uri?) {
        if (state.value.phase != ImportPhase.PICKER) return
        if (uri == null) {
            cancel()
        } else {
            pendingUri = uri
            startIfReady()
        }
    }

    fun pickerUnavailable() {
        if (state.value.phase == ImportPhase.PICKER) {
            mutableState.value = ImageImportState(ImportPhase.ERROR, message = ImportProblem.READ.message)
        }
    }

    fun enterForeground() {
        foreground = true
        startIfReady()
    }

    private fun startIfReady() {
        if (!foreground) return
        val uri = pendingUri ?: return
        pendingUri = null
        process { read(uri) }
    }

    fun leaveForeground() {
        foreground = false
        when (state.value.phase) {
            ImportPhase.IDLE, ImportPhase.PICKER, ImportPhase.SAVING -> Unit
            ImportPhase.PROCESSING -> {
                invalidate()
                mutableState.value = ImageImportState(ImportPhase.ERROR, message = "Import was interrupted. Choose the photo again or enter details by hand.")
            }
            else -> cancel()
        }
    }

    fun cancel() {
        if (state.value.phase == ImportPhase.SAVING) return
        invalidate()
        mutableState.value = ImageImportState()
    }

    private fun invalidate() {
        session++
        pendingUri = null
        processing?.cancel()
        processing = null
    }

    fun retry() {
        val image = state.value.retryImage ?: return
        if (foreground && state.value.phase == ImportPhase.ERROR) process { image }
    }

    private fun process(load: suspend () -> ImportImage) {
        val id = ++session
        mutableState.value = ImageImportState(ImportPhase.PROCESSING)
        processing = viewModelScope.launch {
            var image: ImportImage? = null
            try {
                val epoch = if (automatic) extractionRepository().extractionEpoch() else 0
                val review = withTimeoutOrNull(if (automatic) timeoutMs + 60_000 else timeoutMs) {
                    val loaded = load()
                    image = loaded
                    val started = SystemClock.elapsedRealtime()
                    val lines = ocr.recognize(loaded.bitmap)
                    val elapsed = SystemClock.elapsedRealtime() - started
                    val candidates = if (automatic) {
                        val model = generate ?: throw DocumentExtractionFailure("Automatic import is unavailable. You can enter details by hand.")
                        val located = lines.mapIndexedNotNull { index, (text, region) ->
                            if (text.isBlank() || region?.fits(loaded.bitmap.width, loaded.bitmap.height) != true) null
                            else DocumentLine(1, index + 1, text, region)
                        }
                        extractDocumentValues(located, model).map { (key, value, source) ->
                            ImageCandidate(key, source.text, requireNotNull(source.region), value, selected = true)
                        }
                    } else imageCandidates(loaded.bitmap.width, loaded.bitmap.height, lines)
                    if (!automatic && candidates.isEmpty()) throw ImageImportFailure(ImportProblem.EMPTY)
                    ImageReview(id, loaded, candidates, elapsed)
                } ?: throw ImageImportFailure(ImportProblem.TIMEOUT)
                currentCoroutineContext().ensureActive()
                if (foreground && id == session) {
                    if (!automatic) mutableState.value = ImageImportState(ImportPhase.REVIEW, review)
                    else if (review.candidates.isEmpty()) finish("No details could be verified in the photo.")
                    else {
                        val facts = review.copy(subject = Subject.self).confirmedFacts(extractedLocally = true)
                        mutableState.value = ImageImportState(ImportPhase.SAVING)
                        val result = extractionRepository().saveExtraction(facts, epoch)
                        mutableState.value = ImageImportState(
                            phase = if (result.conflicts.isEmpty()) ImportPhase.IDLE else ImportPhase.REVIEW,
                            message = "New entries saved on this device · ${result.saved}",
                            conflicts = result.conflicts,
                            extractionEpoch = epoch,
                            savedFacts = result.savedFacts,
                        )
                    }
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (id != session || (!foreground && state.value.phase != ImportPhase.SAVING)) return@launch
                val problem = (error as? ImageImportFailure)?.problem ?: ImportProblem.OCR
                val retry = image.takeIf {
                    problem in listOf(ImportProblem.OCR, ImportProblem.BUSY, ImportProblem.TIMEOUT)
                }
                val message = when (error) {
                    is DocumentExtractionFailure -> error.message
                    is MemoryFailure -> "Could not save to this device. Try again."
                    else -> if (automatic && error !is ImageImportFailure) "Automatic import failed. Try again or enter details by hand." else problem.message
                }
                mutableState.value = ImageImportState(ImportPhase.ERROR, retryImage = retry, message = message)
            }
        }
    }

    private fun extractionRepository(): MemoryRepository =
        repository ?: throw DocumentExtractionFailure("Saving on this device is unavailable.")

    fun resolveImport(choice: ImportChoice) {
        val snapshot = state.value
        if (!foreground || snapshot.phase != ImportPhase.REVIEW || choice.conflict !in snapshot.conflicts) return
        mutableState.value = snapshot.copy(phase = ImportPhase.SAVING)
        viewModelScope.launch {
            try {
                val result = extractionRepository().saveExtraction(choice.conflict.incoming, snapshot.extractionEpoch, choice)
                val remaining = snapshot.conflicts - choice.conflict
                mutableState.value = ImageImportState(
                    phase = if (remaining.isEmpty()) ImportPhase.IDLE else ImportPhase.REVIEW,
                    message = "Selected values saved.",
                    conflicts = remaining,
                    extractionEpoch = snapshot.extractionEpoch,
                    savedFacts = snapshot.savedFacts + result.savedFacts,
                )
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                mutableState.value = snapshot.copy(message =
                    if (error is DocumentExtractionFailure) error.message else "Could not save the selected values. Try again.")
            }
        }
    }

    fun change(review: ImageReview, update: (ImageReview) -> ImageReview) {
        val current = activeReview(review.session) ?: return
        mutableState.value = ImageImportState(ImportPhase.REVIEW, update(current))
    }

    fun confirm(session: Long, addToTask: (String, List<Fact>) -> Boolean) {
        val review = activeReview(session) ?: return
        val scope = review.scope ?: return
        val facts = try {
            review.confirmedFacts()
        } catch (_: MemoryFailure) {
            errorMessage("Choose whose information this is and select values up to 2,000 characters.")
            return
        }
        if (scope == ImageScope.TASK) {
            if (review.taskId == null || !addToTask(review.taskId, facts)) {
                change(review) { it.copy(scope = null, taskId = null) }
                errorMessage("The task ended. Start a new task or choose another place to save.")
            } else {
                finish("Photo details added to this task.")
            }
            return
        }

        mutableState.value = ImageImportState(ImportPhase.SAVING, review)
        viewModelScope.launch {
            try {
                save(review.noteId, facts)
                finish("Photo details saved on this device.", facts)
            } catch (_: MemoryFailure) {
                mutableState.value = ImageImportState(ImportPhase.REVIEW, review, message = "Could not save to this device. Try again.")
            }
        }
    }

    private fun activeReview(id: Long): ImageReview? =
        state.value.review?.takeIf { foreground && state.value.phase == ImportPhase.REVIEW && it.session == id }

    private fun finish(message: String, facts: List<Fact> = emptyList()) {
        invalidate()
        mutableState.value = ImageImportState(message = message, savedFacts = facts)
    }

    private fun errorMessage(message: String) {
        mutableState.value = state.value.copy(message = message)
    }
}
