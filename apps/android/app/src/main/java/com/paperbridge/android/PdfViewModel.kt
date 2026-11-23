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

internal enum class PdfPhase { IDLE, PICK, BUSY, REVIEW, READY, SAVE_AS }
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
            reset(PdfState(message = "已取消选择 PDF。", savedFacts = request.savedFacts))
            return
        }
        val automatic = request.mode == PdfMode.AUTO_IMPORT
        runOperation(if (automatic) 80_000 else 20_000) {
            val epoch = if (automatic) repository.extractionEpoch() else 0
            val review = files.open(uri, request.mode == PdfMode.FILL, request.location, automatic)
            if (automatic) {
                val model = generate ?: throw DocumentExtractionFailure("端侧模型不可用，可手动导入。")
                val extracted = extractDocumentValues(review.text?.lines.orEmpty(), model)
                if (extracted.isEmpty()) {
                    mutableState.value = PdfState(message = "没有找到可从 PDF 原文核对的事实。")
                    return@runOperation
                }
                val facts = extracted.map { (key, value, source) ->
                    val digest = review.input.digest
                    val label = "${review.input.name} · SHA-256 $digest · PDF 第 ${source.page} 页，第 ${source.line} 行" +
                        " · 摘录：${source.text} · 端侧模型提取"
                    confirmedFact(key, Subject.self, value).copy(source = Source("pdf:$digest", label, 1, true))
                }
                files.checkSource(review.input)
                val result = repository.saveExtraction(facts, epoch)
                val message = "已在本机新增 ${result.saved} 条事实。"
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
            if (remaining.isEmpty()) mutableState.value = PdfState(message = "已保存所选值。", savedFacts = savedFacts)
            else finish(snapshot.copy(conflicts = remaining, message = "已保存所选值。", savedFacts = savedFacts))
        }
    }

    fun pickerUnavailable() {
        if (state.value.phase == PdfPhase.SAVE_AS) {
            prepared = null
            finish(state.value.copy(message = "系统保存选择器不可用。"))
        } else if (state.value.phase == PdfPhase.PICK) {
            reset(PdfState(message = "系统 PDF 选择器不可用。"))
        }
    }

    fun cancel() = reset(PdfState(savedFacts = state.value.savedFacts))

    fun leaveForeground() {
        if (state.value.phase !in setOf(PdfPhase.IDLE, PdfPhase.PICK, PdfPhase.SAVE_AS)) {
            reset(PdfState(message = "PDF 操作已中断，请重新选择文件。"))
        }
    }

    fun showPage(number: Int) {
        val review = active() ?: return
        runOperation {
            val bitmap = files.preview(review.input, number)
            finish(state.value.copy(page = PdfPagePreview(number, bitmap)))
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
            finish(snapshot.copy(message = "请选择有效的事实值。"))
            return
        }
        val facts = selected.map { candidate ->
            val value = candidate.value.trim()
            val conflict = selected.any { it.key == candidate.key && it.value.trim() != value }
            val correction = if (value != candidate.original) " · 值经修正" else ""
            val label = "${review.input.name} · SHA-256 ${review.input.digest} · PDF 第 ${candidate.page} 页，第 ${candidate.line} 行" +
                " · 摘录：${candidate.excerpt}$correction"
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
                    finish(snapshot.copy(scope = null, taskId = null, message = "原手动任务已结束，请重新选择保存范围。"))
                    return@runOperation
                }
            } else {
                repository.save(id, facts, expectedRevision = 0)
            }
            currentCoroutineContext().ensureActive()
            mutableState.value = if (scope == ImageScope.TASK) PdfState(message = "PDF 事实已加入当前任务。")
                else PdfState(message = "PDF 事实已保存到本机。", savedFacts = facts)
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
        if (active()?.form == null) return
        runOperation {
            val current = repository.pdfFacts()
            val expired = state.value.edits.filterValues { it.binding != null && it.binding !in current }.keys
            finish(clearApprovals(state.value, expired).copy(
                availableFacts = current, showMemory = false,
                message = "资料版本或值已变化，请重新选择来源并批准。".takeIf { expired.isNotEmpty() },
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
        return if (filename.endsWith(".pdf", ignoreCase = true)) filename else "$filename.pdf"
    }

    fun savedAs(uri: Uri?) {
        val snapshot = state.value
        if (snapshot.phase != PdfPhase.SAVE_AS) return
        val output = prepared ?: return
        prepared = null
        if (uri == null) {
            finish(snapshot.copy(message = "已取消保存副本。"))
            return
        }
        val input = snapshot.review?.input ?: return
        val approved = snapshot.edits.filterValues { it.approved }
        runOperation {
            files.deliver(input, output, uri) { validateBindings(approved) }
            currentCoroutineContext().ensureActive()
            finish(snapshot.copy(edits = emptyMap(), message = "PDF 副本已保存并回读。"))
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
                    is PdfApprovalExpired -> "资料版本或值已变化，请重新选择来源并批准。"
                    is TimeoutCancellationException -> "PDF 操作超时，请重试或重新选取。"
                    is InvalidPasswordException -> "此 PDF 有密码，当前无法打开。"
                    is MemoryFailure -> "本机记忆操作失败，请重试。"
                    else -> "无法读取或写入 PDF。请检查文件和授权。"
                }
                val next = if (error is PdfApprovalExpired) clearApprovals(current, error.affected) else current
                if (current.review == null) mutableState.value = PdfState(message = message)
                else finish(next.copy(message = message))
            }
        }
    }
}
