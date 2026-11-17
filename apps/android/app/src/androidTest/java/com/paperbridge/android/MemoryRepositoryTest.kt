package com.paperbridge.android

import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import java.util.UUID
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class MemoryRepositoryTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun rebuildsOrderedProjectionsAndReopensFileWithSameQueuedSnapshot() = runBlocking {
        val file = "pb020-test-${UUID.randomUUID()}.db"
        fun open() = Room.databaseBuilder(context, MemoryDatabase::class.java, file).build()
        try {
            val facts = listOf(testFact("00123"), testFact("虚构学院 🎓", id = "fictional-school", key = FactKey.school))
            val database = open()
            val original = try {
                val repository = MemoryRepository(database)
                val local = repository.save("test-note", facts, 0)
                assertEquals(1L, local.revision)
                assertTrue(database.memory().pending().isEmpty())
                val saved = repository.save("test-note", facts, 1, enqueue = true)
                val projection = database.memory().projections()
                assertEquals(facts, projection.map { Json.decodeFromString<Fact>(it.factJson) })
                assertEquals(listOf(0, 1), projection.map { it.position })
                assertEquals(facts, MemoryContract.factsFromMarkdown(saved.markdown))

                database.memory().clearProjections()
                repository.rebuild()
                assertEquals(projection, database.memory().projections())

                val pending = database.memory().pending().single()
                assertEquals(saved, MemoryContract.decodeSync(pending.payload).memory)
                assertEquals(1L, MemoryContract.decodeSync(pending.payload).baseRevision)
                Triple(saved, projection, pending)
            } finally {
                database.close()
            }

            val reopened = open()
            try {
                val restored = MemoryRepository(reopened).get("test-note")?.memory
                assertEquals(original.first, restored)
                assertEquals(original.second, reopened.memory().projections())
                assertEquals(listOf(original.third), reopened.memory().pending())
            } finally {
                reopened.close()
            }
        } finally {
            context.deleteDatabase(file)
        }
        Unit
    }

    @Test
    fun outboxInsertFailureRollsBackNoteAndProjectionAndAllowsRetry() = inMemory { database, repository ->
        val initial = repository.save("test-note", listOf(testFact("00123")), 0, enqueue = true)
        val dao = database.memory()
        val oldFacts = dao.projections()
        val oldQueue = dao.pending()
        database.openHelper.writableDatabase.execSQL(
            "CREATE TRIGGER test_fail_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'test'); END",
        )
        expectFailure(ErrorCode.STORAGE_FAILED) {
            repository.save("test-note", listOf(testFact("00456")), initial.revision)
        }
        assertEquals(initial, repository.get("test-note")?.memory)
        assertEquals(oldFacts, dao.projections())
        assertEquals(oldQueue, dao.pending())

        database.openHelper.writableDatabase.execSQL("DROP TRIGGER test_fail_outbox")
        val retried = repository.save("test-note", listOf(testFact("00456")), initial.revision)
        assertEquals(2L, retried.revision)
        val pending = dao.pending().single()
        assertNotEquals(oldQueue.single().opId, pending.opId)
        assertEquals(retried, MemoryContract.decodeSync(pending.payload).memory)
        assertEquals("00456", Json.decodeFromString<Fact>(dao.projections().single().factJson).value)
    }

    @Test
    fun rejectsConcurrentStaleEditsAndReplacesQueueWithPrivateValueFreeTombstone() = inMemory { database, repository ->
        val initial = repository.save("test-note", listOf(testFact("00123")), 0, enqueue = true)
        val outcomes = kotlinx.coroutines.coroutineScope {
            listOf("00456", "00789").map { value ->
                async {
                    runCatching { repository.save("test-note", listOf(testFact(value)), initial.revision) }
                }
            }.awaitAll()
        }
        val winner = outcomes.single { it.isSuccess }.getOrThrow()
        val failure = outcomes.single { it.isFailure }.exceptionOrNull() as MemoryFailure
        assertEquals(ErrorCode.CONFLICT, failure.code)
        val dao = database.memory()
        assertEquals(winner, repository.get("test-note")?.memory)
        assertEquals(winner.facts.single(), Json.decodeFromString<Fact>(dao.projections().single().factJson))
        assertEquals(winner, MemoryContract.decodeSync(dao.pending().single().payload).memory)

        val deleted = repository.forget("test-note", winner.revision)
        assertEquals(winner.revision + 1, deleted.revision)
        assertTrue(deleted.deleted)
        assertEquals("", deleted.markdown)
        assertTrue(deleted.facts.isEmpty())
        assertTrue(dao.projections().isEmpty())
        val tombstone = dao.pending().single()
        assertEquals(deleted, MemoryContract.decodeSync(tombstone.payload).memory)
        assertTrue(winner.facts.none { tombstone.payload.contains(it.value) })
        assertTrue(repository.notes.first().isEmpty())
        expectFailure(ErrorCode.CONFLICT) { repository.save("test-note", winner.facts, winner.revision) }
        expectFailure(ErrorCode.CONFLICT) { repository.save("test-note", winner.facts, deleted.revision) }
        assertEquals(deleted, repository.get("test-note")?.memory)

        expectFailure(ErrorCode.STALE) { repository.forget("unknown", 0) }
        repository.erase()
        assertNull(repository.get("test-note"))
        assertTrue(dao.pending().isEmpty())
        assertTrue(dao.projections().isEmpty())
        assertEquals(1L, dao.vaultEpoch())
        repository.save("new-note", listOf(testFact("example")), 0, enqueue = true)
        assertEquals(1L, MemoryContract.decodeSync(dao.pending().single().payload).vaultEpoch)
    }

    private fun inMemory(test: suspend (MemoryDatabase, MemoryRepository) -> Unit) = runBlocking {
        val database = Room.inMemoryDatabaseBuilder(context, MemoryDatabase::class.java).build()
        try {
            test(database, MemoryRepository(database))
        } finally {
            database.close()
        }
    }

    private suspend fun expectFailure(code: ErrorCode, action: suspend () -> Unit) {
        try {
            action()
            fail("Expected $code")
        } catch (error: MemoryFailure) {
            assertEquals(code, error.code)
        }
    }
}

internal fun testFact(value: String, id: String = "fictional-status", key: FactKey = FactKey.status) = Fact(
    id = id,
    key = key,
    value = value,
    subject = Subject.self,
    confirmed = true,
    conflict = false,
    sensitive = false,
    context = "general",
    validUntil = "",
    source = Source("source-$id", "虚构来源", 1, true),
)
