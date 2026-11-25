package com.paperbridge.android

import android.database.sqlite.SQLiteDatabase
import android.os.SystemClock
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import java.security.KeyStore
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncRepositoryTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext

    @Test
    fun migratesV1FileAndLeavesOldOperationUnbound() = runBlocking {
        val name = "pb025-migration-" + UUID.randomUUID() + ".db"
        val fixture = instrumentation.context.assets.open("com.paperbridge.android.MemoryDatabase/1.json")
            .bufferedReader().use { Json.parseToJsonElement(it.readText()).jsonObject.getValue("database").jsonObject }
        val fact = testFact("00123")
        val memory = memory("legacy-note", 7, fact)
        val deleted = memory("legacy-deleted", 2)
        val op = SyncOperation(opId = "legacy-op", deviceId = "local", vaultEpoch = 3,
            noteId = memory.id, baseRevision = 6, memory = memory)
        try {
            context.getDatabasePath(name).parentFile?.mkdirs()
            SQLiteDatabase.openOrCreateDatabase(context.getDatabasePath(name), null).use { db ->
                fixture.getValue("entities").jsonArray.forEach {
                    val table = it.jsonObject
                    db.execSQL(table.getValue("createSql").jsonPrimitive.content
                        .replace("\${TABLE_NAME}", table.getValue("tableName").jsonPrimitive.content))
                }
                fixture.getValue("setupQueries").jsonArray.forEach { db.execSQL(it.jsonPrimitive.content) }
                db.execSQL("INSERT INTO vault_meta VALUES (0, 3)")
                for (note in listOf(memory, deleted)) {
                    db.execSQL("INSERT INTO notes VALUES (?, ?, ?, ?, ?, ?)", arrayOf<Any>(note.id, note.markdown,
                        note.revision, if (note.deleted) 1 else 0, note.updatedAt,
                        Json.encodeToString(mapOf(fact.source.id to "历史设备"))))
                }
                db.execSQL("INSERT INTO fact_projections VALUES (?, ?, ?, ?)",
                    arrayOf<Any>(memory.id, fact.id, 0, Json.encodeToString(fact)))
                db.execSQL("INSERT INTO outbox VALUES (?, ?, ?)", arrayOf(memory.id, op.opId, MemoryContract.encode(op)))
                db.version = 1
            }
            repeat(2) {
                Room.databaseBuilder(context, MemoryDatabase::class.java, name)
                    .addMigrations(MemoryDatabase.migration, MemoryDatabase.resolutionMigration).build().useDatabase { db ->
                        val dao = db.memory()
                        assertEquals(VaultMeta(vaultEpoch = 3), dao.vault())
                        assertEquals(memory, dao.note(memory.id)?.toStoredMemory()?.memory)
                        assertEquals("历史设备", dao.note(memory.id)?.toStoredMemory()?.sourceDevices?.get(fact.source.id))
                        assertEquals(deleted, dao.note(deleted.id)?.toStoredMemory()?.memory)
                        assertEquals(fact, Json.decodeFromString<Fact>(dao.projections().single().factJson))
                        val row = dao.pending().single()
                        assertEquals("UNBOUND", row.stage)
                        assertEquals("push", row.kind)
                        assertEquals("", row.connectionId)
                        assertEquals(memory, MemoryContract.decodeMemory(row.payload))
                        assertNull(dao.connection())
                    }
            }
        } finally {
            context.deleteDatabase(name)
        }
        Unit
    }

    @Test
    fun migratesV2FrozenPayloadAndReopensFile() = runBlocking {
        val name = "pb026-migration-" + UUID.randomUUID() + ".db"
        val fixture = instrumentation.context.assets.open("com.paperbridge.android.MemoryDatabase/2.json")
            .bufferedReader().use { Json.parseToJsonElement(it.readText()).jsonObject.getValue("database").jsonObject }
        val saved = memory("legacy-frozen", 3, testFact("00123"))
        val operation = SyncOperation(opId = "old-op", deviceId = "old-device", vaultEpoch = 2,
            noteId = saved.id, baseRevision = 7, memory = saved)
        val payload = MemoryContract.encode(operation)
        try {
            context.getDatabasePath(name).parentFile?.mkdirs()
            SQLiteDatabase.openOrCreateDatabase(context.getDatabasePath(name), null).use { db ->
                fixture.getValue("entities").jsonArray.forEach {
                    val table = it.jsonObject
                    db.execSQL(table.getValue("createSql").jsonPrimitive.content
                        .replace("\${TABLE_NAME}", table.getValue("tableName").jsonPrimitive.content))
                    table["indices"]?.jsonArray?.forEach { item ->
                        db.execSQL(item.jsonObject.getValue("createSql").jsonPrimitive.content
                            .replace("\${TABLE_NAME}", table.getValue("tableName").jsonPrimitive.content))
                    }
                }
                fixture.getValue("setupQueries").jsonArray.forEach { db.execSQL(it.jsonPrimitive.content) }
                db.execSQL("INSERT INTO outbox VALUES (?, ?, ?, 'FROZEN', ?)", arrayOf(saved.id, operation.opId, "old-hub", payload))
                db.execSQL("INSERT INTO sync_conflicts VALUES (?, ?, 'REVIEW', ?, NULL, 8, 'peer')",
                    arrayOf("old-hub", saved.id, operation.opId))
                db.version = 2
            }
            repeat(2) {
                Room.databaseBuilder(context, MemoryDatabase::class.java, name)
                    .addMigrations(MemoryDatabase.resolutionMigration).build().useDatabase { db ->
                        val row = checkNotNull(db.memory().operation(operation.opId))
                        assertEquals("FROZEN", row.stage)
                        assertEquals("push", row.kind)
                        assertNull(row.baseRevision)
                        assertEquals(payload, row.payload)
                        assertEquals(operation, MemoryContract.decodeSync(row.payload))
                        assertEquals(8L, db.memory().conflict("old-hub", saved.id)?.hubRevision)
                    }
            }
        } finally {
            context.deleteDatabase(name)
        }
        Unit
    }

    @Test
    fun decisionSurvivesAnEditAndAFileReopenAndEpochAcceptanceFencesOldResponses() = runBlocking {
        withFile { open ->
            val op = open().useDatabase { db ->
                val sync = SyncRepository(db)
                val local = MemoryRepository(db)
                val connection = pair(sync)
                val first = local.save("review", listOf(testFact("00123")), 0)
                local.save("local-only", listOf(testFact("only here")), 0)
                sync.approve(Approval(connection.id, checkNotNull(local.get(first.id))))
                val initial = sync.begin()!!.lease
                val remote = memory(first.id, 4)
                assertTrue(sync.applyPage(initial, 0, "0", page("1", listOf(SyncChange("1", remote.id, "peer", remote)))))
                val mirror = SyncNoteResult(0, first.id, "peer", remote)
                val reviewed = sync.compare(initial, mirror)
                val updatedDraft = local.save(first.id, listOf(testFact("updated before confirming")), first.revision)
                val stale = runCatching { sync.resolve(initial, mirror, Decision(reviewed.key, Resolution.RESTORE)) }
                assertEquals(ErrorCode.STALE, (stale.exceptionOrNull() as? MemoryFailure)?.code)
                assertEquals(updatedDraft, local.get(first.id)?.memory)
                val fresh = sync.compare(initial, mirror)
                sync.end(initial)
                val resolved = sync.begin()!!.lease
                sync.resolve(resolved, mirror, Decision(fresh.key, Resolution.RESTORE))
                val decided = checkNotNull(local.get(first.id)).memory
                val edited = local.save(first.id, listOf(testFact("later")), decided.revision)
                assertNotEquals(decided.revision, edited.revision)
                val op = checkNotNull(sync.next(resolved))
                assertEquals(decided, op.operation.memory)
                assertEquals("restore", op.kind)
                assertEquals(4L, op.operation.baseRevision)
                local.save(first.id, listOf(testFact("edited after freeze")), edited.revision)
                assertEquals(op, sync.next(resolved))
                op
            }
            open().useDatabase { db ->
                val sync = SyncRepository(db)
                val lease = sync.begin()!!.lease
                assertEquals(op, sync.next(lease))
                val dao = db.memory()
                val before = dao.pending()
                val mapping = dao.mapping(lease.connectionId, op.operation.noteId)
                val conflict = dao.conflict(lease.connectionId, op.operation.noteId)
                val projections = dao.projections()
                val sql = db.openHelper.writableDatabase
                for (write in listOf("INSERT ON note_sync", "DELETE ON outbox", "INSERT ON sync_conflicts")) {
                    sql.execSQL("CREATE TRIGGER fail_resolution BEFORE $write BEGIN SELECT RAISE(ABORT, 'test'); END")
                    try {
                        assertTrue(write, runCatching { sync.confirm(lease, op, receipt(op, 5)) }.isFailure)
                        assertEquals(mapping, dao.mapping(lease.connectionId, op.operation.noteId))
                        assertEquals(conflict, dao.conflict(lease.connectionId, op.operation.noteId))
                        assertEquals(before, dao.pending())
                        assertEquals(projections, dao.projections())
                    } finally {
                        sql.execSQL("DROP TRIGGER fail_resolution")
                    }
                }
                assertTrue(sync.confirm(lease, op, receipt(op, 5)))
                assertEquals("edited after freeze", db.memory().note(op.operation.noteId)?.toStoredMemory()?.memory?.facts?.single()?.value)
                assertEquals(1, db.memory().pending().size)
                sync.fail(lease, HubFailure(HubIssue.EPOCH, result = SyncFailure(false, "STALE", vaultEpoch = 1)))
                assertNull(sync.current(lease))
                assertFalse(sync.applyPage(lease, 0, "1", page("2")))
                assertTrue(runCatching { sync.pairingBaseline() }.isFailure)
                val warning = checkNotNull(sync.epochReview())
                sync.acceptEpoch(warning)
                assertNull(db.memory().note(op.operation.noteId))
                assertTrue(db.memory().pending().isEmpty())
                assertEquals("only here", db.memory().note("local-only")?.toStoredMemory()?.memory?.facts?.single()?.value)
                assertFalse(checkNotNull(db.memory().connection()).enabled)
                assertEquals("0", db.memory().connection()?.cursor)
                assertFalse(sync.confirm(lease, op, receipt(op, 5)))
                sync.enable(lease.connectionId, true)
                val newLease = checkNotNull(sync.begin()).lease
                sync.fail(newLease, HubFailure(HubIssue.EPOCH, result = SyncFailure(false, "STALE", vaultEpoch = 2)))
                val newerWarning = checkNotNull(sync.epochReview())
                val oldAccept = runCatching { sync.acceptEpoch(warning) }
                assertEquals(ErrorCode.STALE, (oldAccept.exceptionOrNull() as? MemoryFailure)?.code)
                assertEquals(newerWarning, sync.epochReview())
                sync.acceptEpoch(newerWarning)
                assertEquals(2L, dao.connection()?.epoch)
            }
        }
    }

    @Test
    fun reenteredContentRestoresAnEmptyLocalAndRemoteTombstone() = runBlocking {
        withFile { open ->
            open().useDatabase { db ->
                val sync = SyncRepository(db)
                val connection = pair(sync)
                val lease = sync.begin()!!.lease
                val deleted = memory("already-deleted", 2)
                assertTrue(sync.applyPage(lease, 0, "0", page("2",
                    listOf(SyncChange("2", deleted.id, "peer", deleted)))))
                val mirror = SyncNoteResult(0, deleted.id, "peer", deleted)
                assertNull(db.memory().conflict(connection.id, deleted.id))
                val review = sync.compare(lease, mirror)
                assertTrue(review.local?.memory?.deleted == true)
                sync.resolve(lease, mirror, Decision(review.key, Resolution.RESTORE,
                    replacement = FactKey.NAME to "Fictional new value"))
                val frozen = checkNotNull(sync.next(lease))
                assertEquals("restore", frozen.kind)
                assertEquals(2L, frozen.operation.baseRevision)
                assertEquals("Fictional new value", frozen.operation.memory.facts.single().value)
                assertEquals("Entered and confirmed by you", frozen.operation.memory.facts.single().source.label)
                assertTrue(sync.confirm(lease, frozen, receipt(frozen, 3)))
                val local = MemoryRepository(db)
                val restored = checkNotNull(local.get(deleted.id)).memory
                local.forget(restored.id, restored.revision)
                val newer = memory(deleted.id, 4, testFact("PB026 private canary"))
                assertTrue(sync.applyPage(lease, 0, "2", page("3", listOf(SyncChange("3", newer.id, "peer", newer)))))
                val dao = db.memory()
                assertTrue(dao.note(deleted.id)?.deleted == true)
                assertTrue(dao.projections().none { it.noteId == deleted.id })
                assertNull(dao.conflict(connection.id, deleted.id)?.candidate)
                val preview = sync.compare(lease, SyncNoteResult(0, newer.id, "peer", newer))
                assertTrue(preview.local?.memory?.deleted == true)
                assertEquals(newer, preview.remote.memory)
            }
        }
    }

    @Test
    fun failedReceiptAndReopenKeepExactRequestAndNextEditUsesHubRevision() = runBlocking {
        withFile { open ->
            val (first, edited) = open().useDatabase { db ->
                val sync = SyncRepository(db)
                val local = MemoryRepository(db)
                val connection = pair(sync)
                var note = local.save("note", listOf(testFact("00123")), 0)
                repeat(6) { note = local.save(note.id, note.facts, note.revision) }
                sync.approve(Approval(connection.id, checkNotNull(local.get(note.id))))
                val lease = sync.begin()!!.lease
                assertNull(sync.next(lease))
                assertTrue(sync.applyPage(lease, 0, "0", page()))
                val first = checkNotNull(sync.next(lease))
                assertEquals(7L, first.operation.memory.revision)
                assertEquals(0L, first.operation.baseRevision)
                val edited = local.save(note.id, listOf(testFact("00456")), note.revision)
                assertEquals(first, sync.next(lease))

                db.openHelper.writableDatabase.execSQL(
                    "CREATE TRIGGER fail_ack BEFORE DELETE ON outbox WHEN old.stage = 'FROZEN' BEGIN SELECT RAISE(ABORT, 'test'); END",
                )
                assertTrue(runCatching { sync.confirm(lease, first, receipt(first, 1)) }.isFailure)
                assertEquals(0L, db.memory().mapping(connection.id, note.id)?.hubRevision)
                assertEquals(first, sync.next(lease))
                db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_ack")
                first to edited
            }
            open().useDatabase { db ->
                val sync = SyncRepository(db)
                val local = MemoryRepository(db)
                val lease = sync.begin()!!.lease
                assertEquals(first, sync.next(lease))
                assertTrue(sync.confirm(lease, first, receipt(first, 1)))
                assertEquals("0", db.memory().connection()?.cursor)
                assertEquals(edited, local.get(edited.id)?.memory)
                val second = checkNotNull(sync.next(lease))
                assertNotEquals(first.operation.opId, second.operation.opId)
                assertEquals(1L, second.operation.baseRevision)
                assertEquals(edited, second.operation.memory)

                val deleted = local.forget(edited.id, edited.revision)
                assertEquals(second, sync.next(lease))
                assertTrue(sync.confirm(lease, second, receipt(second, 2)))
                val third = checkNotNull(sync.next(lease))
                assertEquals(deleted, third.operation.memory)
                assertEquals(2L, third.operation.baseRevision)
                assertFalse(third.payload.contains("00456"))
            }
        }
    }

    @Test
    fun pageRollsBackAndHigherRevisionConflictsWithoutReplacingLocalDraftBase() = runBlocking {
        withFile { open ->
            open().useDatabase { db ->
                val sync = SyncRepository(db)
                val local = MemoryRepository(db)
                val connection = pair(sync)
                val original = local.save("collision", listOf(testFact("local")), 0)
                val lease = sync.begin()!!.lease
                val remote = memory("mirror", 7, testFact("虚构学院 🎓"))
                val candidate = memory(original.id, 1, testFact("different"))
                val next = "9007199254740993"
                val incoming = page(next, listOf(SyncChange("1", remote.id, "other", remote),
                    SyncChange(next, candidate.id, "other", candidate)))
                val dao = db.memory()
                val sql = db.openHelper.writableDatabase
                val projections = dao.projections()
                for (write in listOf(
                    "INSERT ON fact_projections",
                    "INSERT ON note_sync",
                    "INSERT ON sync_conflicts",
                    "UPDATE OF cursor ON hub_connection WHEN NEW.cursor != OLD.cursor",
                )) {
                    sql.execSQL("CREATE TRIGGER fail_page BEFORE $write BEGIN SELECT RAISE(ABORT, 'test'); END")
                    try {
                        assertTrue(write, runCatching { sync.applyPage(lease, 0, "0", incoming) }.isFailure)
                        assertNull(local.get(remote.id))
                        assertEquals(original, local.get(original.id)?.memory)
                        assertEquals(projections, dao.projections())
                        assertNull(dao.mapping(connection.id, remote.id))
                        assertNull(dao.conflict(connection.id, original.id))
                        assertEquals("0", dao.connection()?.cursor)
                    } finally {
                        sql.execSQL("DROP TRIGGER fail_page")
                    }
                }

                assertTrue(sync.applyPage(lease, 0, "0", incoming))
                assertEquals(next, db.memory().connection()?.cursor)
                assertEquals(original, local.get(original.id)?.memory)
                assertEquals(candidate, MemoryContract.decodeMemory(checkNotNull(db.memory()
                    .conflict(connection.id, original.id)?.candidate)))
                val mirrored = checkNotNull(local.get(remote.id))
                assertEquals(mapOf(remote.facts.single().source.id to null), mirrored.sourceDevices)
                assertEquals(1L, mirrored.memory.revision)
                assertFalse(sync.applyPage(lease, 0, "0", incoming))
                assertEquals(mirrored, local.get(remote.id))
                val newCursor = "9007199254740994"
                assertTrue(sync.applyPage(lease, 0, next,
                    page(newCursor, listOf(SyncChange(newCursor, remote.id, "other", remote.copy(revision = 6))))))
                assertEquals(mirrored, local.get(remote.id))
                assertTrue(db.memory().pending().isEmpty())
            }
        }
    }

    @Test
    fun oldResultsAfterPauseRePairAndEraseCannotRestoreState() = runBlocking {
        withFile { open ->
            open().useDatabase { db ->
                val sync = SyncRepository(db)
                val local = MemoryRepository(db)
                val first = pair(sync)
                local.save("note", listOf(testFact("local")), 0)
                sync.approve(Approval(first.id, local.get("note")!!))
                val paused = sync.begin()!!.lease
                sync.enable(first.id, false)
                sync.enable(first.id, true)
                assertFalse(sync.applyPage(paused, 0, "0", page()))

                val previous = sync.begin()!!.lease
                assertTrue(sync.applyPage(previous, 0, "0", page()))
                val oldOp = sync.next(previous)!!
                val second = pair(sync)
                assertFalse(sync.confirm(previous, oldOp, receipt(oldOp, 1)))
                val running = sync.begin()!!.lease
                assertTrue(sync.applyPage(running, 0, "0", page()))
                assertNull(sync.next(running))
                sync.approve(Approval(second.id, local.get("note")!!))
                val frozen = sync.next(running)!!
                assertNotEquals(oldOp.operation.opId, frozen.operation.opId)
                local.erase()
                val remote = memory("remote", 1, testFact("candidate"))
                assertFalse(sync.applyPage(running, 0, "0", page("2", listOf(SyncChange("2", remote.id, "other", remote)))))
                assertFalse(sync.confirm(running, frozen, receipt(frozen, 1)))
            }
            open().useDatabase { db ->
                val dao = db.memory()
                assertTrue(dao.activeNotes().isEmpty())
                assertTrue(dao.pending().isEmpty())
                assertTrue(dao.projections().isEmpty())
                assertNull(dao.mapping(dao.connection()!!.id, "note"))
                assertEquals("0", dao.connection()?.cursor)
                assertEquals(false, dao.connection()?.enabled)
                assertEquals(0L, dao.connection()?.epoch)
                assertEquals(1L, dao.vault()?.vaultEpoch)
                assertTrue(dao.vault()!!.fence > 1)
            }
        }
    }

    @Test
    fun keystoreBindsCiphertextAndRequiresNewPairAfterKeyLoss() = runBlocking {
        val store = HubTokenStore()
        val token = "a".repeat(43)
        val id = UUID.randomUUID().toString()
        val origin = "https://localhost:19447"
        val identity = PairIdentity(UUID.randomUUID().toString(), token, "2099-01-01T00:00:00.000Z")
        val connection = store.protect(id, origin, identity)
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        try {
            val duplicate = store.protect(id, origin, identity)
            assertFalse(connection.tokenIv.contentEquals(duplicate.tokenIv))
            withFile { open ->
                open().useDatabase { db -> SyncRepository(db).pair(connection, VaultMeta(vaultEpoch = 0)) }
                open().useDatabase { db ->
                    val persisted = db.memory().connection()!!
                    assertFalse(persisted.tokenCiphertext.toString(Charsets.UTF_8).contains(token))
                    assertEquals(token, HubTokenStore().open(persisted))
                    for (bad in listOf(persisted.copy(origin = "https://localhost:19448"),
                        persisted.copy(id = "other"), persisted.copy(deviceId = "other"),
                        persisted.copy(tokenCiphertext = persisted.tokenCiphertext.reversedArray()))) {
                        assertEquals(HubIssue.AUTH, (runCatching { store.open(bad) }.exceptionOrNull() as HubFailure).issue)
                    }
                    keyStore.deleteEntry(connection.tokenAlias)
                    assertEquals(HubIssue.AUTH, (runCatching { store.open(persisted) }.exceptionOrNull() as HubFailure).issue)
                }
            }
        } finally {
            keyStore.deleteEntry(connection.tokenAlias)
        }
    }

    @Test
    fun initialEpochProbeAndRetryDeadlineSurviveReopenWithoutAnotherRequest() = runBlocking {
        val token = "b".repeat(43)
        val identity = PairIdentity(UUID.randomUUID().toString(), token, "2099-01-01T00:00:00.000Z")
        val store = HubTokenStore()
        val retryAt = System.currentTimeMillis() + 60_000
        val epochs = mutableListOf<Long>()
        val sent = mutableListOf<String>()
        val transport = object : HubTransport {
            override suspend fun pair(origin: String, name: String, code: String) = identity
            override suspend fun device(origin: String, token: String, expectedId: String) {
                assertEquals(identity.deviceId, expectedId)
            }
            override suspend fun pull(origin: String, token: String, epoch: Long, cursor: String): SyncPullResult {
                epochs.add(epoch)
                assertEquals("0", cursor)
                if (epochs.size == 1) throw HubFailure(HubIssue.EPOCH,
                    result = SyncFailure(false, "STALE", vaultEpoch = 4))
                return page().copy(vaultEpoch = 4)
            }
            override suspend fun push(
                origin: String, token: String, operation: SyncOperation, payload: String,
            ): SyncPushResult {
                sent.add(payload)
                assertEquals(identity.token, token)
                throw HubFailure(HubIssue.RATE, retryAt = retryAt)
            }
        }

        withFile { open ->
            open().useDatabase { db ->
                val sync = SyncRepository(db)
                val coordinator = SyncCoordinator(sync, transport, store)
                assertTrue(coordinator.pair("https://localhost", "fictional", "c".repeat(43)))
                assertTrue(epochs.isEmpty())
                assertTrue(sent.isEmpty())
                val id = checkNotNull(db.memory().connection()).id
                val local = MemoryRepository(db)
                local.save("rate-test", listOf(testFact("00123")), 0)
                sync.approve(Approval(id, checkNotNull(local.get("rate-test"))))
                sync.enable(id, true)
                coordinator.run()
                assertEquals(listOf(0L, 4L), epochs)
                assertEquals("RATE", db.memory().connection()?.status)
                assertEquals(retryAt, db.memory().connection()?.retryAt)
                assertEquals(sent.single(), db.memory().pending().single().payload)
            }
            open().useDatabase { db ->
                val sync = SyncRepository(db)
                SyncCoordinator(sync, transport, store).run()
                assertEquals(listOf(0L, 4L), epochs)
                assertEquals(sent.single(), db.memory().pending().single().payload)
                val connection = checkNotNull(db.memory().connection())
                db.memory().putConnection(connection.copy(expiresAt = "2000-01-01T00:00:00.000Z"))
                assertNull(sync.begin())
                assertEquals("AUTH", db.memory().connection()?.status)
                assertEquals(sent.single(), db.memory().pending().single().payload)
            }
        }
    }

    @Test
    fun reviewSettlesPersistedFrozenRequestBeforeFetchingNewComparison() = runBlocking {
        val store = HubTokenStore()
        val identity = PairIdentity(UUID.randomUUID().toString(), "e".repeat(43), "2099-01-01T00:00:00Z")
        val origin = "https://localhost"
        val connection = store.protect(UUID.randomUUID().toString(), origin, identity)
        val routes = mutableListOf<String>()
        var unavailable = true
        lateinit var frozen: FrozenMemory
        lateinit var remote: SyncNoteResult
        val transport = object : HubTransport {
            override suspend fun pair(origin: String, name: String, code: String) = error("Already paired")
            override suspend fun device(origin: String, token: String, expectedId: String) = error("Already paired")
            override suspend fun pull(origin: String, token: String, epoch: Long, cursor: String) =
                error("Review uses a single-note request")

            override suspend fun push(
                origin: String, token: String, operation: SyncOperation, payload: String,
            ): SyncPushResult {
                routes += "push"
                assertEquals(frozen.operation, operation)
                assertEquals(frozen.payload, payload)
                if (unavailable) throw HubFailure(HubIssue.NETWORK)
                return receipt(frozen, 1)
            }

            override suspend fun note(origin: String, token: String, epoch: Long, noteId: String): SyncNoteResult {
                routes += "note"
                return remote
            }
        }

        try {
            withFile { open ->
                open().useDatabase { db ->
                    val repo = SyncRepository(db)
                    val local = MemoryRepository(db)
                    repo.pair(connection, repo.vault())
                    repo.enable(connection.id, true)
                    val lease = checkNotNull(repo.begin()).lease
                    assertTrue(repo.applyPage(lease, 0, "0", page()))
                    val original = local.save("frozen-review", listOf(testFact("PB026 initial")), 0)
                    repo.approve(Approval(connection.id, checkNotNull(local.get(original.id))))
                    frozen = checkNotNull(repo.next(lease))
                    local.save(original.id, listOf(testFact("PB026 later draft")), original.revision)
                    val latest = memory(original.id, 2, testFact("PB026 peer mirror"))
                    remote = SyncNoteResult(0, original.id, "peer", latest)
                    assertTrue(repo.applyPage(lease, 0, "0", page("1", listOf(SyncChange("1", original.id, "peer", latest)))))
                    repo.end(lease)
                    val before = db.memory().pending()
                    assertEquals(setOf("PENDING", "FROZEN"), before.map { it.stage }.toSet())
                    val failed = runCatching { SyncCoordinator(repo, transport, store).review(connection.id, original.id) }
                    assertEquals(HubIssue.NETWORK, (failed.exceptionOrNull() as? HubFailure)?.issue)
                    assertEquals(listOf("push"), routes)
                    assertEquals(before, db.memory().pending())
                }
                open().useDatabase { db ->
                    val repo = SyncRepository(db)
                    val stillFrozen = db.memory().pending().single { it.stage == "FROZEN" }
                    assertEquals(frozen.payload, stillFrozen.payload)
                    assertEquals(frozen.operation.opId, stillFrozen.opId)
                    val persisted = checkNotNull(db.memory().connection())
                    db.memory().putConnection(persisted.copy(retryAt = 0))
                    unavailable = false
                    val view = checkNotNull(SyncCoordinator(repo, transport, store).review(connection.id, remote.noteId))
                    assertEquals(listOf("push", "push", "note"), routes)
                    assertEquals("PB026 later draft", view.local?.memory?.facts?.single()?.value)
                    assertEquals(remote, view.remote)
                    assertEquals("PENDING", db.memory().pending().single().stage)
                }
            }
        } finally {
            KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(connection.tokenAlias)
        }
    }

    @Test
    fun manualRoundBoundsRequestsAndCancelsAtDeadline() = runBlocking {
        val store = HubTokenStore()
        val origin = "https://localhost"
        val identity = PairIdentity(UUID.randomUUID().toString(), "d".repeat(43), "2099-01-01T00:00:00.000Z")
        val connection = store.protect(UUID.randomUUID().toString(), origin, identity)
        val requested = mutableListOf<String>()
        var slow = false
        val transport = object : HubTransport {
            override suspend fun pair(origin: String, name: String, code: String) = error("Already paired")
            override suspend fun device(origin: String, token: String, expectedId: String) = error("Already paired")
            override suspend fun push(
                origin: String, token: String, operation: SyncOperation, payload: String,
            ): SyncPushResult = error("No approved note to send")

            override suspend fun pull(origin: String, token: String, epoch: Long, cursor: String): SyncPullResult {
                requested += cursor
                if (slow) delay(40_000)
                val next = (cursor.toLong() + 1).toString()
                val note = memory("paged-note", next.toLong(), testFact("fictional page"))
                return SyncPullResult(0, next, "50", true, listOf(SyncChange(next, note.id, "peer", note)))
            }
        }
        try {
            withFile { open ->
                open().useDatabase { db ->
                    val sync = SyncRepository(db)
                    sync.pair(connection, sync.vault())
                    sync.enable(connection.id, true)
                    val coordinator = SyncCoordinator(sync, transport, store)
                    coordinator.run()
                    assertEquals((0..11).map(Int::toString), requested)
                    assertEquals("12", db.memory().connection()?.cursor)
                    assertFalse(checkNotNull(db.memory().connection()).reconciled)
                    assertNull(coordinator.lease())

                    slow = true
                    val started = SystemClock.elapsedRealtime()
                    withTimeout(45_000) { coordinator.run() }
                    assertTrue(SystemClock.elapsedRealtime() - started >= 34_000)
                    assertEquals((0..12).map(Int::toString), requested)
                    val stalled = checkNotNull(db.memory().connection())
                    assertEquals("12", stalled.cursor)
                    assertEquals(HubIssue.TIMEOUT.name, stalled.status)
                    assertEquals(1, stalled.retryCount)
                    assertTrue(stalled.retryAt > System.currentTimeMillis())
                    assertNull(coordinator.lease())
                }
            }
        } finally {
            KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(connection.tokenAlias)
        }
    }

    private suspend fun withFile(test: suspend (() -> MemoryDatabase) -> Unit) {
        val name = "pb025-test-" + UUID.randomUUID() + ".db"
        try {
            test { Room.databaseBuilder(context, MemoryDatabase::class.java, name).build() }
        } finally {
            context.deleteDatabase(name)
        }
    }

    private suspend fun pair(sync: SyncRepository): HubConnection {
        val connection = HubConnection(id = UUID.randomUUID().toString(), origin = "https://localhost",
            deviceId = UUID.randomUUID().toString(), expiresAt = "2099-01-01T00:00:00.000Z",
            tokenAlias = "test", tokenIv = byteArrayOf(), tokenCiphertext = byteArrayOf())
        sync.pair(connection, sync.vault())
        sync.enable(connection.id, true)
        return connection
    }

    private fun memory(id: String, revision: Long, fact: Fact? = null): Memory {
        val facts = listOfNotNull(fact)
        return Memory(id = id, revision = revision, markdown = if (fact == null) "" else MemoryContract.markdownFor(facts),
            facts = facts, deleted = fact == null, updatedAt = Instant.parse("2026-11-18T00:00:00Z").toString())
    }

    private fun page(next: String = "0", changes: List<SyncChange> = emptyList()) =
        SyncPullResult(0, next, next, false, changes)

    private fun receipt(frozen: FrozenMemory, serverRevision: Long) = frozen.operation.let {
        SyncPushResult(true, it.opId, it.noteId, it.vaultEpoch, serverRevision, serverRevision.toString())
    }
}

private inline fun <T> MemoryDatabase.useDatabase(block: (MemoryDatabase) -> T): T =
    try {
        block(this)
    } finally {
        close()
    }
