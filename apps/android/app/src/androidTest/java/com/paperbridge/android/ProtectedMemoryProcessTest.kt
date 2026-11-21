package com.paperbridge.android

import android.content.Context
import android.content.ContextWrapper
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

class ProtectedMemoryProcessTest {
    @Test
    fun migrateAcrossForcedStop() = runBlocking(Dispatchers.IO) {
        val phase = InstrumentationRegistry.getArguments().getString("pb042CrashPhase")
        assumeTrue(phase == "interrupt" || phase == "retry")
        val app = InstrumentationRegistry.getInstrumentation().targetContext
        val directory = File(app.noBackupFilesDir, "pb042-process-test")
        val context = isolatedMemoryContext(app, directory)
        val legacy = context.getDatabasePath(ProtectedMemory.LEGACY)
        val target = context.getDatabasePath(ProtectedMemory.SEALED)
        val marker = File(directory, "ready-to-stop")
        val fact = testFact("PB042 forced-stop sample", "process-test-fact", FactKey.NAME)

        if (phase == "interrupt") {
            check(directory.mkdir())
            val db = Room.databaseBuilder(context, MemoryDatabase::class.java, ProtectedMemory.LEGACY).build()
            try {
                val repository = MemoryRepository(db)
                repository.save("process-test-live", listOf(fact), 0, enqueue = true)
                val forgotten = repository.save("process-test-forgotten", listOf(fact), 0)
                repository.forget(forgotten.id, forgotten.revision)
            } finally {
                db.close()
            }
            val paused = object : ContextWrapper(context) {
                override fun getApplicationContext(): Context = this
                override fun getDatabasePath(name: String): File {
                    val path = context.getDatabasePath(name)
                    if (name == "paperbridge-memory.migration.db" && path.length() > 0L) {
                        marker.writeText("encrypted staging file exists; live database not switched")
                        runBlocking { delay(90_000) }
                        error("Test process must be stopped by the host")
                    }
                    return path
                }
            }
            ProtectedMemory(paused).open(null).first.close()
            error("No staging checkpoint was reached")
        }

        assertTrue(marker.isFile)
        assertTrue(legacy.isFile)
        assertFalse(target.exists())
        val db = ProtectedMemory(context).open(null).first
        try {
            val repository = MemoryRepository(db)
            val current = checkNotNull(repository.get("process-test-live")).memory
            assertEquals(1L, current.revision)
            assertEquals(listOf(fact), current.facts)
            val forgotten = checkNotNull(repository.get("process-test-forgotten")).memory
            assertEquals(2L, forgotten.revision)
            assertTrue(forgotten.deleted)
            assertTrue(forgotten.markdown.isEmpty())
            assertTrue(forgotten.facts.isEmpty())
            assertEquals(current, MemoryContract.decodeMemory(db.memory().pending().single().payload))
            assertEquals(1, db.memory().projections().size)
            assertFalse(legacy.exists())
        } finally {
            db.close()
            directory.deleteRecursively()
        }
    }
}
