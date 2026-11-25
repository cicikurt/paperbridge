package com.paperbridge.android

import android.graphics.Bitmap
import android.net.Uri
import androidx.annotation.RequiresApi
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

internal enum class PdfPhase { IDLE, PICK, BUSY, REVIEW, READY, SAVE_AS, DONE }
internal enum class PdfMode { IMPORT, AUTO_IMPORT, FILL, SOURCE }
internal data class PdfEdit(val value: String, val binding: PdfFactBinding? = null, val approved: Boolean = false)
internal data class PdfPagePreview(val page: Int, val bitmap: Bitmap)

internal data class PdfState(
    val phase: PdfPhase = PdfPhase.IDLE,
    val mode: PdfMode = PdfMode.IMPORT,
    val review: PdfReview? = null,
    val edits: Map<String, PdfEdit> = emptyMap(),
    val availableFacts: List<PdfFactBinding> = emptyList(),
    val page: PdfPagePreview? = null,
    val location: PdfLocation? = null,
    val subject: Subject? = null,
    val scope: ImageScope? = null,
    val taskId: String? = null,
    val showMemory: Boolean = false,
    val message: String? = null,
    val conflicts: List<ImportConflict> = emptyList(),
    val extractionEpoch: Long = 0,
    val savedFacts: List<Fact> = emptyList(),
)

private class PdfApprovalExpired(val affected: Set<String>) : Exception()

@RequiresApi(35)
internal class PdfViewModel(
    private val files: PdfFiles,
    private val repository: MemoryRepository,
    private val generate: (suspend (String) -> LocalModelResponse)? = null,
) : ViewModel() {
    private val mutableState = MutableStateFlow(PdfState())
    val state = mutableState.asStateFlow()
    private var job: Job? = null
    private var generation = 0L
    private var noteId = UUID.randomUUID().toString()
    private var prepared: ByteArray? = null

    fun beginPicker(mode: PdfMode, location: PdfLocation? = null): Boolean {
        if (state.value.phase !in setOf(PdfPhase.IDLE, PdfPhase.REVIEW)) return false
        val savedFacts = state.value.savedFacts.takeIf { mode == PdfMode.FILL || mode == PdfMode.SOURCE }.orEmpty()
        reset(PdfState(phase = PdfPhase.PICK, mode = mode, location = location, savedFacts = savedFacts))
        noteId = UUID.randomUUID().toString()
        return true
    }

    fun picked(uri: Uri?) {
        val request = state.value
        if (request.phase != PdfPhase.PICK) return
        if (uri == null) {
            reset(PdfState(message = "PDF selection cancelled.", savedFacts = request.savedFacts))
            return
        }
        val automatic = request.mode == PdfMode.AUTO_IMPORT
        runOperation(if (automatic) 80_000 else 20_000) {
            val epoch = if (automatic) repository.extractionEpoch() else 0
            val review = files.open(uri, request.mode == PdfMode.FILL, request.location, automatic)
            if (automatic) {
                val model = generate ?: throw DocumentExtractionFailure("Automatic import is unavailable. You can enter details by hand.")
                val extracted = extractDocumentValues(review.text?.lines.orEmpty(), model)
                if (extracted.isEmpty()) {
                    mutableState.value = PdfState(message = "No details could be verified in the PDF.")
                    return@runOperation
                }
                val facts = extracted.map { (key, value, source) ->
                    val digest = review.input.digest
                    val label = "${review.input.name} · SHA-256 $digest · PDF page ${source.page}, line ${source.line}" +
                        " · Excerpt: ${source.text} · Found on this device"
                    confirmedFact(key, Subject.self, value).copy(source = Source("pdf:$digest", label, 1, true))
                }
                files.checkSource(review.input)
                val result = repository.saveExtraction(facts, epoch)
                val message = "New entries saved on this device · ${result.saved}"
                if (result.conflicts.isEmpty()) mutableState.value = PdfState(message = message, savedFacts = result.savedFacts)
                else finish(request.copy(review = review.copy(text = null), conflicts = result.conflicts,
                    message = message, extractionEpoch = epoch, savedFacts = result.savedFacts))
                return@runOperation
            }
            val choices = if (review.form?.blocked == null && review.form != null) repository.pdfFacts() else emptyList()
            val page = request.location?.let { PdfPagePreview(it.page, files.preview(review.input, it.page)) }
            finish(request.copy(review = review, page = page, availableFacts = choices))
        }
    }

    fun resolveImport(choice: ImportChoice) {
        val review = active() ?: return
        val snapshot = state.value
        if (choice.conflict !in snapshot.conflicts) return
        runOperation {
            files.checkSource(review.input)
            val result = repository.saveExtraction(choice.conflict.incoming, snapshot.extractionEpoch, choice)
            val remaining = snapshot.conflicts - choice.conflict
            val savedFacts = snapshot.savedFacts + result.savedFacts
            if (remaining.isEmpty()) mutableState.value = PdfState(message = "Selected values saved.", savedFacts = savedFacts)
            else finish(snapshot.copy(conflicts = remaining, message = "Selected values saved.", savedFacts = savedFacts))
        }
    }

    fun pickerUnavailable() {
        if (state.value.phase == PdfPhase.SAVE_AS) {
            prepared = null
            finish(state.value.copy(message = "The save dialog is unavailable on this device."))
        } else if (state.value.phase == PdfPhase.PICK) {
            reset(PdfState(message = "The PDF picker is unavailable on this device."))
        }
    }

    fun cancel() = reset(PdfState(savedFacts = state.value.savedFacts))

    fun leaveForeground() {
        if (state.value.phase !in setOf(PdfPhase.IDLE, PdfPhase.PICK, PdfPhase.SAVE_AS, PdfPhase.DONE)) {
            reset(PdfState(message = "The PDF operation was interrupted. Choose the file again."))
        }
    }

    fun showPage(number: Int) {
        val review = active() ?: return
        runOperation {
            val bitmap = files.preview(review.input, number)
            finish(state.value.copy(page = PdfPagePreview(number, bitmap)))
        }
    }

    fun closePage() {
        val snapshot = state.value
        if (snapshot.phase == PdfPhase.REVIEW && snapshot.mode == PdfMode.IMPORT) {
            mutableState.value = snapshot.copy(page = null, message = null)
        }
    }

    fun changeCandidate(index: Int, update: (PdfCandidate) -> PdfCandidate) {
        val review = active() ?: return
        val text = review.text ?: return
        val candidates = text.candidates.mapIndexed { i, candidate -> if (i == index) update(candidate) else candidate }
        mutableState.value = state.value.copy(review = review.copy(text = text.copy(candidates = candidates)), message = null)
    }

    fun chooseSubject(subject: Subject) {
        if (active() != null) mutableState.value = state.value.copy(subject = subject)
    }

    fun chooseScope(scope: ImageScope, manual: ManualTask?) {
        if (active() != null) {
            mutableState.value = state.value.copy(scope = scope, taskId = manual?.id.takeIf { scope == ImageScope.TASK })
        }
    }

    fun confirm(addToTask: (String, List<Fact>) -> Boolean) {
        val review = active() ?: return
        val snapshot = state.value
        val subject = snapshot.subject ?: return
        val scope = snapshot.scope ?: return
        val selected = review.text?.candidates.orEmpty().filter { it.selected }
        if (selected.isEmpty() || selected.any { it.value.isBlank() || it.value.length > 2000 }) {
            finish(snapshot.copy(message = "Choose a valid value."))
            return
        }
        val facts = selected.map { candidate ->
            val value = candidate.value.trim()
            val conflict = selected.any { it.key == candidate.key && it.value.trim() != value }
            val correction = if (value != candidate.original) " · Value edited" else ""
            val label = "${review.input.name} · SHA-256 ${review.input.digest} · PDF page ${candidate.page}, line ${candidate.line}" +
                " · Excerpt: ${candidate.excerpt}$correction"
            confirmedFact(candidate.key, subject, value).copy(
                conflict = conflict, source = Source("pdf:${review.input.digest}", label, 1, true),
            )
        }
        val id = noteId
        runOperation {
            files.checkSource(review.input)
            MemoryContract.validateFacts(facts)
            if (scope == ImageScope.TASK) {
                val task = snapshot.taskId
                if (task == null || !addToTask(task, facts)) {
                    finish(snapshot.copy(scope = null, taskId = null, message = "The task ended. Choose where to save again."))
                    return@runOperation
                }
            } else {
                repository.save(id, facts, expectedRevision = 0)
            }
            currentCoroutineContext().ensureActive()
            mutableState.value = if (scope == ImageScope.TASK) PdfState(message = "PDF details added to this task.")
                else PdfState(message = "PDF details saved on this device.", savedFacts = facts)
        }
    }

    fun edit(field: PdfField, value: String, binding: PdfFactBinding? = null) {
        if (active()?.form?.fields?.contains(field) != true || field.reason != null) return
        mutableState.value = state.value.copy(
            edits = state.value.edits + (field.name to PdfEdit(value, binding)),
            message = null,
        )
    }

    fun approve(field: PdfField, approved: Boolean) {
        if (active()?.form?.fields?.contains(field) != true) return
        val edit = state.value.edits[field.name] ?: return
        if (approved && field.error(edit.value) != null) return
        mutableState.value = state.value.copy(edits = state.value.edits + (field.name to edit.copy(approved = approved)), message = null)
    }

    fun manageMemory() {
        if (active()?.form != null) mutableState.value = state.value.copy(showMemory = true)
    }

    fun resumeForm() {
        val snapshot = state.value
        if (snapshot.phase !in setOf(PdfPhase.REVIEW, PdfPhase.DONE) || snapshot.review?.form == null) return
        runOperation {
            val current = repository.pdfFacts()
            val expired = state.value.edits.filterValues { it.binding != null && it.binding !in current }.keys
            finish(clearApprovals(state.value, expired).copy(
                availableFacts = current, showMemory = false,
                message = "Saved information changed. Choose the source and approve the value again.".takeIf { expired.isNotEmpty() },
            ))
        }
    }

    fun prepareCopy() {
        val review = active() ?: return
        val approved = state.value.edits.filterValues { it.approved }
        if (approved.isEmpty()) return
        runOperation {
            validateBindings(approved)
            val output = files.prepare(review.input, approved.mapValues { it.value.value })
            validateBindings(approved)
            currentCoroutineContext().ensureActive()
            prepared = output
            mutableState.value = state.value.copy(phase = PdfPhase.READY, message = null)
        }
    }

    fun beginSaveAs(): String? {
        val snapshot = state.value
        if (snapshot.phase != PdfPhase.READY || prepared == null) return null
        val filename = snapshot.review?.input?.name ?: return null
        mutableState.value = snapshot.copy(phase = PdfPhase.SAVE_AS)
        val stem = if (filename.endsWith(".pdf", ignoreCase = true)) filename.dropLast(4) else filename
        return "$stem-filled.pdf"
    }

    fun savedAs(uri: Uri?) {
        val snapshot = state.value
        if (snapshot.phase != PdfPhase.SAVE_AS) return
        val output = prepared ?: return
        prepared = null
        if (uri == null) {
            finish(snapshot.copy(message = "Saving the copy was cancelled."))
            return
        }
        val input = snapshot.review?.input ?: return
        val approved = snapshot.edits.filterValues { it.approved }
        runOperation {
            files.deliver(input, output, uri) { validateBindings(approved) }
            currentCoroutineContext().ensureActive()
            mutableState.value = snapshot.copy(phase = PdfPhase.DONE, edits = emptyMap(), message = null)
        }
    }

    private suspend fun validateBindings(edits: Map<String, PdfEdit>) {
        if (edits.values.none { it.binding != null }) return
        val available = repository.pdfFacts()
        val expired = edits.filterValues { it.binding != null && it.binding !in available }.keys
        if (expired.isNotEmpty()) throw PdfApprovalExpired(expired)
    }

    private fun clearApprovals(state: PdfState, affected: Set<String>): PdfState =
        state.copy(edits = state.edits.mapValues { (name, edit) ->
            if (name in affected) PdfEdit("") else edit
        })

    private fun active() = state.value.review.takeIf { state.value.phase == PdfPhase.REVIEW }

    private fun finish(snapshot: PdfState) {
        mutableState.value = snapshot.copy(phase = PdfPhase.REVIEW)
    }

    private fun reset(next: PdfState) {
        generation++
        job?.cancel()
        job = null
        prepared = null
        mutableState.value = next
    }

    private fun runOperation(timeoutMs: Long = 20_000, block: suspend () -> Unit) {
        val token = ++generation
        mutableState.value = state.value.copy(phase = PdfPhase.BUSY, message = null)
        job = viewModelScope.launch {
            try {
                withTimeout(timeoutMs) { block() }
            } catch (error: Exception) {
                if (token != generation || (error is CancellationException && error !is TimeoutCancellationException)) return@launch
                val current = state.value
                val message = when (error) {
                    is PdfFailure -> error.message
                    is DocumentExtractionFailure -> error.message
                    is PdfApprovalExpired -> "Saved information changed. Choose the source and approve the value again."
                    is TimeoutCancellationException -> "The PDF operation took too long. Try again or choose the file again."
                    is InvalidPasswordException -> "This PDF is password-protected."
                    is MemoryFailure -> "Could not open or save information. Try again."
                    else -> "Could not read or save the PDF. Check the file and its permissions."
                }
                val next = if (error is PdfApprovalExpired) clearApprovals(current, error.affected) else current
                if (current.review == null) mutableState.value = PdfState(message = message)
                else finish(next.copy(message = message))
            }
        }
    }
}
