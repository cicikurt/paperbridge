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

internal class MemoryRepository(private val database: MemoryDatabase) {
    private val dao = database.memory()

    val notes = dao.observeNotes().map { rows -> rows.map { it.toStoredMemory() } }

    suspend fun get(id: String): StoredMemory? = storage {
        dao.note(id)?.toStoredMemory()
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
            val epoch = dao.vaultEpoch() ?: 0
            dao.clearNotes()
            dao.clearPending()
            dao.putVault(VaultMeta(vaultEpoch = epoch + 1))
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
        dao.putNote(NoteRow(id, note.markdown, note.revision, deleted, note.updatedAt, Json.encodeToString(sourceDevices)))
        dao.removeProjections(id)
        dao.putProjections(note.projections())
        val shouldQueue = enqueue || dao.hasPending(id)
        dao.removePending(id)
        if (shouldQueue) {
            val op = SyncOperation(
                opId = UUID.randomUUID().toString(),
                deviceId = "local",
                vaultEpoch = dao.vaultEpoch() ?: 0,
                noteId = id,
                baseRevision = expectedRevision,
                memory = note,
            )
            dao.putPending(PendingMemory(id, op.opId, MemoryContract.encode(op)))
        }
        return note
    }

    private fun Memory.projections() = facts.mapIndexed { index, fact ->
        FactProjection(id, fact.id, index, Json.encodeToString(fact))
    }

    private fun NoteRow.toStoredMemory() = StoredMemory(
        memory = Memory(
            id = id,
            revision = revision,
            markdown = markdown,
            facts = if (deleted) emptyList() else MemoryContract.factsFromMarkdown(markdown),
            deleted = deleted,
            updatedAt = updatedAt,
        ),
        sourceDevices = Json.decodeFromString(sourceDevices),
    )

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
