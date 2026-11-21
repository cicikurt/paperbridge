package com.paperbridge.android

import android.content.Context
import android.content.ContextWrapper
import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.UUID

internal fun isolatedMemoryContext(app: Context, directory: File): Context = object : ContextWrapper(app) {
    override fun getApplicationContext(): Context = this
    override fun getNoBackupFilesDir(): File = directory
    override fun getDatabasePath(name: String): File = File(directory, name)
    override fun deleteDatabase(name: String): Boolean = SQLiteDatabase.deleteDatabase(getDatabasePath(name))
}

private inline fun <T> MemoryDatabase.withDatabase(work: (MemoryDatabase) -> T): T =
    try { work(this) } finally { close() }

class ProtectedMemoryTest {
    @Test
    fun migratesRoomAndRecoversWithoutTheDeviceEnvelope() = runBlocking(Dispatchers.IO) {
        val app = InstrumentationRegistry.getInstrumentation().targetContext
        val directory = File(app.noBackupFilesDir, "protected-test-${UUID.randomUUID()}").apply { mkdirs() }
        val context = isolatedMemoryContext(app, directory)
        try {
            val marker = "PB042_ANDROID_SYNTHETIC_7A39"
            val fact = testFact(marker, "fact-pb042", FactKey.NAME)
            val original = Room.databaseBuilder(context, MemoryDatabase::class.java, ProtectedMemory.LEGACY)
                .build().withDatabase { db -> MemoryRepository(db).save("pb042-test-note", listOf(fact), 0, enqueue = true) }
            val failedDestination = object : ContextWrapper(context) {
                override fun getDatabasePath(name: String): File = if (name == "paperbridge-memory.migration.db") {
                    File(directory, "missing-parent/$name")
                } else context.getDatabasePath(name)
            }
            assertTrue(runCatching { ProtectedMemory(failedDestination).open(null) }.isFailure)
            assertTrue(context.getDatabasePath(ProtectedMemory.LEGACY).exists())
            assertFalse(context.getDatabasePath(ProtectedMemory.SEALED).exists())
            val protection = ProtectedMemory(context)
            val (db, code) = protection.open(null)
            assertNotNull(code)
            db.withDatabase {
                assertEquals(original, MemoryRepository(it).get(original.id)?.memory)
                assertEquals(1, it.memory().projections().size)
                assertEquals(original, MemoryContract.decodeMemory(it.memory().pending().single().payload))
            }
            val actual = context.getDatabasePath(ProtectedMemory.SEALED)
            assertFalse(context.getDatabasePath(ProtectedMemory.LEGACY).exists())
            assertFalse(actual.readBytes().toString(Charsets.ISO_8859_1).contains(marker))
            assertTrue(File(directory, "memory-key-v1").delete())
            assertTrue(runCatching { protection.open(null) }.isFailure)
            assertTrue(runCatching { protection.open("0".repeat(64)) }.isFailure)
            assertTrue(actual.exists())
            protection.open(code!!).first.withDatabase {
                val repository = MemoryRepository(it)
                assertEquals(original, repository.get(original.id)?.memory)
                repository.forget(original.id, original.revision)
            }
            protection.open(null).first.withDatabase {
                val deleted = checkNotNull(MemoryRepository(it).get(original.id)).memory
                assertTrue(deleted.deleted)
                assertTrue(deleted.facts.isEmpty())
                assertTrue(deleted.markdown.isEmpty())
                assertTrue(it.memory().projections().isEmpty())
                assertFalse(it.memory().pending().single().payload.contains(marker))
            }
        } finally {
            directory.deleteRecursively()
        }
    }
}
