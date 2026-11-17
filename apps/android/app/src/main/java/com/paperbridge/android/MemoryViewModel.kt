package com.paperbridge.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.UUID
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal data class MemoryEntry(val note: StoredMemory, val fact: Fact, val needsReview: Boolean)

internal data class MemoryEditor(
    val original: MemoryEntry? = null,
    val key: FactKey = FactKey.NAME,
    val subject: Subject = Subject.self,
    val value: String = "",
) {
    fun toFact(): Fact {
        val old = original?.fact
        if (old != null) return old.copy(key = key, subject = subject, value = value)
        val id = UUID.randomUUID().toString()
        return Fact(
            id = id,
            key = key,
            value = value,
            subject = subject,
            confirmed = true,
            conflict = false,
            sensitive = false,
            context = "general",
            validUntil = "",
            source = Source(id, "由用户确认", 1, true),
        )
    }
}

internal data class MemoryUiState(
    val entries: List<MemoryEntry> = emptyList(),
    val query: String = "",
    val editor: MemoryEditor? = null,
    val busy: Boolean = false,
    val error: ErrorCode? = null,
    val message: String? = null,
)

internal class MemoryViewModel(private val repository: MemoryRepository) : ViewModel() {
    private val mutableState = MutableStateFlow(MemoryUiState())
    val state = mutableState.asStateFlow()

    init {
        viewModelScope.launch {
            repository.notes
                .catch { mutableState.update { it.copy(error = ErrorCode.STORAGE_FAILED) } }
                .collect { notes ->
                    val review = detectedConflicts(notes.flatMap { it.memory.facts })
                    val entries = notes.flatMap { note ->
                        note.memory.facts.map { fact -> MemoryEntry(note, fact, fact.conflict || fact in review) }
                    }
                    mutableState.update { it.copy(entries = entries) }
                }
        }
    }

    fun search(query: String) = mutableState.update { it.copy(query = query) }

    fun edit(entry: MemoryEntry? = null) = mutableState.update {
        val editor = if (entry == null) MemoryEditor() else MemoryEditor(entry, entry.fact.key, entry.fact.subject, entry.fact.value)
        it.copy(editor = editor, error = null, message = null)
    }

    fun changeEditor(editor: MemoryEditor) = mutableState.update { it.copy(editor = editor) }

    fun closeEditor() = mutableState.update { it.copy(editor = null, error = null) }

    fun save() {
        val editor = state.value.editor ?: return
        val fact = validateEditor(editor) ?: return
        val note = editor.original?.note?.memory
        val facts = note?.facts?.map { if (it.id == fact.id) fact else it } ?: listOf(fact)
        updateMemory {
            repository.save(note?.id ?: UUID.randomUUID().toString(), facts, note?.revision ?: 0)
            mutableState.update { it.copy(editor = null, message = "已保存到本机") }
        }
    }

    fun saveForTask(taskId: String, addFact: (String, Fact) -> Boolean) {
        val editor = state.value.editor ?: return
        if (editor.original != null) return
        val fact = validateEditor(editor) ?: return
        if (!addFact(taskId, fact)) {
            mutableState.update { it.copy(error = ErrorCode.STALE) }
            return
        }
        mutableState.update { it.copy(editor = null, error = null, message = "已加入当前任务") }
    }

    fun reload() {
        val original = state.value.editor?.original ?: return
        updateMemory {
            val latest = repository.get(original.note.memory.id)
            val fact = latest?.memory?.facts?.find { it.id == original.fact.id }
            if (latest == null || fact == null) {
                closeEditor()
                mutableState.update { it.copy(message = "该事实已删除") }
            } else {
                edit(MemoryEntry(latest, fact, fact.conflict))
            }
        }
    }

    fun delete(entry: MemoryEntry) = updateMemory {
        val note = entry.note.memory
        if (note.facts.size == 1) {
            repository.forget(note.id, note.revision)
        } else {
            repository.save(note.id, note.facts.filterNot { it.id == entry.fact.id }, note.revision)
        }
        mutableState.update { it.copy(editor = null, message = "已删除") }
    }

    fun erase(onErased: () -> Unit) = updateMemory {
        repository.erase()
        onErased()
        mutableState.update { it.copy(query = "", editor = null, message = "已清空本机记忆") }
    }

    private fun validateEditor(editor: MemoryEditor): Fact? {
        val fact = editor.toFact()
        if (fact.value.isBlank()) {
            mutableState.update { it.copy(error = ErrorCode.INVALID_INPUT) }
            return null
        }
        return try {
            MemoryContract.validateFacts(listOf(fact))
            fact
        } catch (error: MemoryFailure) {
            mutableState.update { it.copy(error = error.code) }
            null
        }
    }

    private fun updateMemory(block: suspend () -> Unit) {
        if (state.value.busy) return
        mutableState.update { it.copy(busy = true, error = null, message = null) }
        viewModelScope.launch {
            try {
                block()
            } catch (error: MemoryFailure) {
                mutableState.update { it.copy(error = error.code) }
            } finally {
                mutableState.update { it.copy(busy = false) }
            }
        }
    }
}

internal fun detectedConflicts(
    facts: List<Fact>,
    today: LocalDate = LocalDate.now(ZoneOffset.UTC),
): Set<Fact> = facts.filter { fact ->
    fact.subject == Subject.self && fact.confirmed && !fact.sensitive &&
        fact.context == "general" && fact.source.available && fact.source.label.isNotBlank() &&
        fact.value.isNotBlank() &&
        (fact.validUntil.isEmpty() || runCatching { LocalDate.parse(fact.validUntil) >= today }.getOrDefault(false))
}.groupBy { it.key }.values.filter { group ->
    group.any { it.conflict } || group.map { it.value.trim() }.distinct().size > 1
}.flatten().toSet()
