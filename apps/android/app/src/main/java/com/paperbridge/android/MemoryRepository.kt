package com.paperbridge.android

import androidx.room.withTransaction
import java.time.Instant
import java.time.format.DateTimeFormatterBuilder
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json

internal data class StoredMemory(
    val memory: Memory,
    // A present key marks a remote source, even when its device name is unknown.
    val sourceDevices: Map<String, String?> = emptyMap(),
)

internal data class PdfFactBinding(val noteId: String, val revision: Long, val fact: Fact)

internal fun confirmedFact(key: FactKey, subject: Subject, value: String): Fact {
    val id = UUID.randomUUID().toString()
    return Fact(id = id, key = key, value = value, subject = subject, confirmed = true,
        conflict = false, sensitive = false, context = "general", validUntil = "",
        source = Source(id, "由用户确认", 1, true))
}

internal class MemoryRepository(private val database: MemoryDatabase) {
    private val dao = database.memory()

    val notes = dao.observeNotes().map { rows -> rows.map { it.toStoredMemory() } }

    suspend fun get(id: String): StoredMemory? = storage {
        dao.note(id)?.toStoredMemory()
    }

    suspend fun pdfFacts(): List<PdfFactBinding> = storage {
        database.withTransaction {
            val connection = dao.connection()
            val notes = dao.activeNotes().filter { note ->
                connection == null || (dao.conflict(connection.id, note.id) == null &&
                    (connection.observedEpoch == null || dao.mapping(connection.id, note.id) == null))
            }.map { it.toStoredMemory().memory }
            val review = detectedConflicts(notes.flatMap { it.facts })
            notes.flatMap { note ->
                note.facts.filter { it.usablePersonalFact() && !it.conflict && it !in review }
                    .map { PdfFactBinding(note.id, note.revision, it) }
            }
        }
    }

    // Confirmed candidates from an importer use the same write path as the memory editor.
    suspend fun save(
        id: String,
        facts: List<Fact>,
        expectedRevision: Long,
        enqueue: Boolean = false,
        sourceDevices: Map<String, String?> = emptyMap(),
    ): Memory {
        MemoryContract.validateFacts(facts)
        return storage {
            database.withTransaction {
                val old = dao.note(id)
                if (old?.deleted == true || (old?.revision ?: 0) != expectedRevision) {
                    throw MemoryFailure(ErrorCode.CONFLICT)
                }
                val previousDevices = old?.let { Json.decodeFromString<Map<String, String?>>(it.sourceDevices) }
                    .orEmpty()
                val usedSources = facts.map { it.source.id }.toSet()
                val devices = (previousDevices + sourceDevices).filterKeys { it in usedSources }
                write(id, facts, expectedRevision, deleted = false, enqueue = enqueue, sourceDevices = devices)
            }
        }
    }

    suspend fun forget(id: String, expectedRevision: Long, enqueue: Boolean = false): Memory = storage {
        database.withTransaction {
            val old = dao.note(id) ?: throw MemoryFailure(ErrorCode.STALE)
            if (old.revision != expectedRevision || old.deleted) throw MemoryFailure(ErrorCode.CONFLICT)
            write(id, emptyList(), expectedRevision, deleted = true, enqueue = enqueue, sourceDevices = emptyMap())
        }
    }

    suspend fun rebuild() = storage {
        database.withTransaction {
            dao.clearProjections()
            for (row in dao.activeNotes()) {
                dao.putProjections(row.toStoredMemory().memory.projections())
            }
        }
    }

    suspend fun erase() = storage {
        database.withTransaction {
            val vault = dao.vault() ?: VaultMeta(vaultEpoch = 0)
            dao.clearNotes()
            dao.clearPending()
            dao.clearMappings()
            dao.clearConflicts()
            dao.connection()?.let {
                val status = it.status.takeIf { value -> value in setOf("AUTH", "EPOCH", "FORBIDDEN", "PROTOCOL") }.orEmpty()
                dao.putConnection(it.copy(enabled = false, reconciled = false, cursor = "0", status = status))
            }
            dao.putVault(vault.copy(vaultEpoch = vault.vaultEpoch + 1, fence = vault.fence + 1))
        }
    }

    private suspend fun write(
        id: String,
        facts: List<Fact>,
        expectedRevision: Long,
        deleted: Boolean,
        enqueue: Boolean,
        sourceDevices: Map<String, String?>,
    ): Memory {
        val note = Memory(
            id = id,
            revision = expectedRevision + 1,
            markdown = if (deleted) "" else MemoryContract.markdownFor(facts),
            facts = facts,
            deleted = deleted,
            updatedAt = timestamp.format(Instant.now()),
        )
        MemoryContract.validate(note)
        dao.writeNote(note, sourceDevices)
        val connection = dao.connection()
        val approved = connection != null && dao.mapping(connection.id, id) != null
        val unbound = dao.pending("", id).isNotEmpty()
        val decision = connection?.let { dao.conflict(it.id, id)?.resolutionOpId }?.let { dao.operation(it) }
        if (decision?.stage == "PENDING" && decision.baseRevision != null) {
            val frozen = decision.freeze(connection, decision.baseRevision)
            dao.removeOperation(decision.opId)
            dao.putPending(decision.copy(stage = "FROZEN", payload = frozen.payload))
        }
        dao.removeUnsent(id)
        if (deleted) dao.removeCandidate(id)
        if (approved || enqueue || unbound) {
            dao.enqueue(note, connection?.id?.takeIf { approved }.orEmpty())
        }
        return note
    }

    private suspend inline fun <T> storage(block: () -> T): T = try {
        block()
    } catch (error: CancellationException) {
        throw error
    } catch (error: MemoryFailure) {
        throw error
    } catch (_: Exception) {
        throw MemoryFailure(ErrorCode.STORAGE_FAILED)
    }

    private companion object {
        val timestamp = DateTimeFormatterBuilder().appendInstant(3).toFormatter()
    }
}

internal suspend fun MemoryDao.enqueue(memory: Memory, connection: String) {
    putPending(PendingMemory(memory.id, UUID.randomUUID().toString(), connection,
        if (connection.isEmpty()) "UNBOUND" else "PENDING", MemoryContract.encode(memory)))
}

internal suspend fun MemoryDao.writeNote(memory: Memory, sourceDevices: Map<String, String?>) {
    with(memory) {
        putNote(NoteRow(id, markdown, revision, deleted, updatedAt, Json.encodeToString(sourceDevices)))
        removeProjections(id)
        putProjections(projections())
    }
}

private fun Memory.projections() = facts.mapIndexed { index, fact ->
    FactProjection(id, fact.id, index, Json.encodeToString(fact))
}

internal fun NoteRow.toStoredMemory() = StoredMemory(
    memory = Memory(id = id, revision = revision, markdown = markdown,
        facts = if (deleted) emptyList() else MemoryContract.factsFromMarkdown(markdown),
        deleted = deleted, updatedAt = updatedAt),
    sourceDevices = Json.decodeFromString(sourceDevices),
)
