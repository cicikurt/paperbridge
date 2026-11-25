package com.paperbridge.android

import android.os.ParcelFileDescriptor
import android.os.Process
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.lifecycle.SavedStateHandle
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.security.MessageDigest
import java.time.Instant
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test

class SyncLiveResponseTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun realComposeReviewRestoresAHubTombstone() {
        val arguments = InstrumentationRegistry.getArguments()
        assumeTrue(arguments.getString("pb026Live") == "true")
        val port = checkNotNull(arguments.getString("pb026Port")).toInt()
        val epoch = checkNotNull(arguments.getString("pb026Epoch")).toLong()
        val origin = "https://localhost:$port"
        val context = compose.activity.applicationContext
        val name = "pb026-live-" + UUID.randomUUID() + ".db"
        val protectedDirectory = if (BuildConfig.PROTECTED_MEMORY) File(context.noBackupFilesDir, name).apply { mkdirs() } else null
        fun openDatabase() = if (protectedDirectory == null) {
            Room.databaseBuilder(context, MemoryDatabase::class.java, name).build()
        } else {
            ProtectedMemory(isolatedMemoryContext(context, protectedDirectory)).open(null).first
        }
        val database = runBlocking(Dispatchers.IO) { openDatabase() }
        val memory = MemoryRepository(database)
        val repo = SyncRepository(database)
        val transport = GatedTransport()
        val coordinator = SyncCoordinator(repo, transport)
        val model = SyncViewModel(repo, coordinator)
        val memoryModel = MemoryViewModel(memory)
        val task = TaskViewModel(SavedStateHandle(), FirebaseLocalModelAdapter(context))
        val noteId = "pb026-android-live"
        try {
            val peer = runBlocking {
                transport.pair(origin, "PB026 API Peer", pairingCode())
            }
            suspend fun peerWrite(base: Long, text: String?) {
                val facts = text?.let { listOf(testFact(it)) }.orEmpty()
                val memory = Memory(id = noteId, revision = base + 1, facts = facts, deleted = text == null,
                    markdown = if (text == null) "" else MemoryContract.markdownFor(facts),
                    updatedAt = Instant.now().toString())
                val op = SyncOperation(opId = UUID.randomUUID().toString(), deviceId = peer.deviceId,
                    vaultEpoch = epoch, noteId = noteId, baseRevision = base, memory = memory)
                transport.push(origin, peer.token, op, MemoryContract.encode(op))
            }
            runBlocking { peerWrite(0, "PB026 Android initial") }
            val appCode = pairingCode()
            compose.setContent { PaperBridgeScreen(task, memoryModel, syncModel = model, openDiagnostics = {}) }
            compose.onNodeWithText("Settings").performClick()
            compose.onNodeWithText("Device sync").performClick()
            compose.onNodeWithText("Connect a sync service").performClick()
            compose.onNodeWithText("Sync service HTTPS address").performScrollTo().performTextInput(origin)
            compose.onNodeWithText("Device name").performScrollTo().performTextInput("PB026 Android")
            compose.onNodeWithText("One-time pairing code").performScrollTo().performTextInput(appCode)
            compose.onNodeWithText("Pair", substring = false).performScrollTo().performClick()
            compose.waitUntil(20_000) { model.summary.value.connectionId != null && !model.state.value.busy }
            compose.onNodeWithText("Enable receiving", substring = false).performScrollTo().performClick()
            compose.onNodeWithText("Confirm receiving").performClick()
            compose.waitUntil(5_000) { model.summary.value.enabled }
            compose.onNodeWithText("Sync now").performScrollTo().performClick()
            compose.waitUntil(20_000) { noteId in model.summary.value.approved && !model.state.value.busy }
            if (arguments.getString("pb042ReadChrome") == "true") {
                val values = runBlocking { memory.notes.first().flatMap { it.memory.facts.map(Fact::value) } }
                assertTrue("PB042 from protected Chrome" in values)
                assertFalse("PB026 local-only note" in values)
                return
            }

            runBlocking {
                val original = checkNotNull(memory.get(noteId)).memory
                memory.save(noteId, listOf(testFact("PB026 Android restored")), original.revision)
                peerWrite(1, null)
            }
            compose.onNodeWithText("Sync now").performScrollTo().performClick()
            compose.waitUntil(20_000) { noteId in model.summary.value.conflicts && !model.state.value.busy }
            compose.onNodeWithText("Review synced entry").performScrollTo().performClick()
            compose.onNodeWithText("Refresh and compare").performScrollTo().performClick()
            compose.waitUntil(20_000) { model.state.value.review?.remote?.memory?.deleted == true && !model.state.value.busy }
            compose.onNodeWithText("Restore the previewed entry on the service").performScrollTo().performClick()
            compose.waitUntil(10_000) { model.summary.value.conflicts[noteId]?.resolutionOpId != null && !model.state.value.busy }
            compose.onNodeWithText("Close", substring = false).performClick()
            val restoreGate = Gate("restore").also { transport.gate = it }
            compose.onNodeWithText("Sync now").performScrollTo().performClick()
            val delayedReceipt = runBlocking { withTimeout(15_000) { restoreGate.received.await() } }
            assertEquals(3L, MemoryContract.decodePushResult(delayedReceipt.toString(Charsets.UTF_8)).serverRevision)
            runBlocking { memory.erase() }
            assertCleared(database)
            restoreGate.release.complete(Unit)
            compose.waitUntil(10_000) { !model.state.value.busy }
            assertCleared(database)
            val recovered = runBlocking { transport.note(origin, peer.token, epoch, noteId) }
            assertEquals(3L, recovered.memory.revision)
            assertEquals("PB026 Android restored", recovered.memory.facts.single().value)

            compose.onNodeWithText("Enable receiving", substring = false).performScrollTo().performClick()
            compose.onNodeWithText("Confirm receiving").performClick()
            compose.waitUntil(5_000) { model.summary.value.enabled }
            compose.onNodeWithText("Sync now").performScrollTo().performClick()
            compose.waitUntil(20_000) { noteId in model.summary.value.approved && !model.state.value.busy }
            runBlocking {
                val local = checkNotNull(memory.get(noteId)).memory
                memory.save(noteId, listOf(testFact("PB026 local unsynced")), local.revision)
                peerWrite(3, "PB026 Android restored")
            }
            compose.onNodeWithText("Sync now").performScrollTo().performClick()
            compose.waitUntil(20_000) { noteId in model.summary.value.conflicts && !model.state.value.busy }
            compose.onNodeWithText("Review synced entry").performScrollTo().performClick()
            val noteGate = Gate("note").also { transport.gate = it }
            compose.onNodeWithText("Refresh and compare").performScrollTo().performClick()
            val delayedMirror = runBlocking { withTimeout(15_000) { noteGate.received.await() } }
            assertEquals(4L, MemoryContract.decodeNoteResult(delayedMirror.toString(Charsets.UTF_8)).memory.revision)
            runBlocking { memory.erase() }
            noteGate.release.complete(Unit)
            compose.waitUntil(10_000) { !model.state.value.busy }
            assertCleared(database)
            assertEquals(null, model.state.value.review)
            val reopened = runBlocking(Dispatchers.IO) { openDatabase() }
            try { assertCleared(reopened) } finally { reopened.close() }
            assertEquals(TaskPhase.IDLE, task.state.value.phase)

            val privateCanary = "PB026 private live Hub canary"
            runBlocking { peerWrite(4, "PB026 Android before local deletion") }
            compose.onNodeWithText("Enable receiving", substring = false).performScrollTo().performClick()
            compose.onNodeWithText("Confirm receiving").performClick()
            compose.waitUntil(5_000) { model.summary.value.enabled }
            compose.onNodeWithText("Sync now").performScrollTo().performClick()
            compose.waitUntil(20_000) { noteId in model.summary.value.approved && !model.state.value.busy }
            compose.onNodeWithText("Saved info", substring = false).performClick()
            compose.onNodeWithText("Search saved info").performTextInput("PB026 Android before local deletion")
            compose.onNodeWithContentDescription("More options for Current status").performScrollTo().performClick()
            compose.onNodeWithText("Delete", substring = false).performClick()
            compose.onNodeWithText("Confirm", substring = false).performClick()
            compose.waitUntil(10_000) { runBlocking { database.memory().note(noteId)?.deleted == true } }
            runBlocking { peerWrite(5, privateCanary) }

            compose.onNodeWithText("Settings", substring = false).performClick()
            compose.onNodeWithText("Device sync").performClick()
            compose.onNodeWithText("Sync now").performScrollTo().performClick()
            compose.waitUntil(20_000) { noteId in model.summary.value.conflicts && !model.state.value.busy }
            runBlocking {
                assertNull(database.memory().conflict(checkNotNull(model.summary.value.connectionId), noteId)?.candidate)
                assertTrue(database.memory().projections().none { it.noteId == noteId })
            }
            compose.onNodeWithText("Review synced entry").performScrollTo().performClick()
            compose.onNodeWithText("Refresh and compare").performScrollTo().performClick()
            compose.waitUntil(20_000) {
                model.state.value.review?.remote?.memory?.facts?.singleOrNull()?.value == privateCanary
            }
            compose.onNodeWithText("Deleted on this device").assertExists()
            compose.onNodeWithText("Service version 6 · Last updated by ${peer.deviceId}").assertExists()
            assertTrue(model.state.value.review?.local?.memory?.deleted == true)
            Log.i("PB026Acceptance", "Compose keeps a local tombstone and presents the newer Hub value only after explicit review")
            if (BuildConfig.PROTECTED_MEMORY) {
                compose.onNodeWithText("Close", substring = false).performClick()
                val approvedId = "pb042-android-published"
                val marker = "PB042 from protected Android"
                runBlocking {
                    memory.save(approvedId, listOf(testFact(marker)), 0)
                    memory.save("pb042-android-local", listOf(testFact("PB042 Android local only")), 0)
                    val connectionId = checkNotNull(model.summary.value.connectionId)
                    repo.approve(Approval(connectionId, checkNotNull(memory.get(approvedId))))
                }
                compose.waitUntil(10_000) { approvedId in model.summary.value.queued }
                compose.onNodeWithText("Sync now").performScrollTo().performClick()
                compose.waitUntil(20_000) { !model.state.value.busy && approvedId !in model.summary.value.queued }
                val published = runBlocking { transport.note(origin, peer.token, epoch, approvedId) }
                assertEquals(marker, published.memory.facts.single().value)
            }
        } finally {
            transport.gate?.release?.complete(Unit)
            database.close()
            context.deleteDatabase(name)
            protectedDirectory?.deleteRecursively()
        }
    }

    @Test
    fun revokedAndExpiredCredentialsKeepAndroidConflictsAndFrozenRestores() = runBlocking {
        val arguments = InstrumentationRegistry.getArguments()
        assumeTrue(arguments.getString("pb026Auth") == "true")
        val port = checkNotNull(arguments.getString("pb026Port")).toInt()
        val epoch = checkNotNull(arguments.getString("pb026Epoch")).toLong()
        val origin = "https://localhost:$port"
        val context = compose.activity.applicationContext
        val transport = HttpsHubTransport()
        val peer = transport.pair(origin, "PB026 authentication peer", pairingCode())

        for (mode in listOf("revoked", "expired")) {
            for (route in listOf("note", "restore")) {
                val name = "pb026-auth-${UUID.randomUUID()}.db"
                val database = Room.databaseBuilder(context, MemoryDatabase::class.java, name).build()
                try {
                    val dao = database.memory()
                    val repo = SyncRepository(database)
                    val local = MemoryRepository(database)
                    val coordinator = SyncCoordinator(repo, transport)
                    val noteId = UUID.randomUUID().toString()

                    suspend fun writeToHub(base: Long, value: String?) {
                        val facts = value?.let { listOf(testFact(it)) }.orEmpty()
                        val mirror = Memory(id = noteId, revision = base + 1, facts = facts, deleted = value == null,
                            markdown = if (value == null) "" else MemoryContract.markdownFor(facts),
                            updatedAt = Instant.now().toString())
                        val operation = SyncOperation(opId = UUID.randomUUID().toString(), deviceId = peer.deviceId,
                            vaultEpoch = epoch, noteId = noteId, baseRevision = base, memory = mirror)
                        transport.push(origin, peer.token, operation, MemoryContract.encode(operation))
                    }

                    assertTrue(coordinator.pair(origin, "PB026 Android $mode $route", pairingCode()))
                    val connection = checkNotNull(dao.connection())
                    repo.enable(connection.id, true)
                    writeToHub(0, "PB026 authentication baseline")
                    repeat(4) { if (local.get(noteId) == null) coordinator.run() }
                    val baseline = checkNotNull(local.get(noteId)).memory
                    val draft = local.save(noteId, listOf(testFact("PB026 authentication draft")), baseline.revision)
                    writeToHub(1, null)
                    coordinator.run()
                    assertTrue(dao.conflict(connection.id, noteId) != null)
                    if (route == "restore") {
                        val review = checkNotNull(coordinator.review(connection.id, noteId))
                        coordinator.review(connection.id, noteId, Decision(review.key, Resolution.RESTORE))
                        val lease = checkNotNull(repo.begin()).lease
                        assertEquals("restore", repo.next(lease)?.kind)
                        repo.end(lease)
                    }
                    val pending = dao.pending()
                    val beforeFailure = local.get(noteId)
                    assertEquals(draft.facts, beforeFailure?.memory?.facts)
                    if (route == "restore") assertEquals("FROZEN", pending.single().stage)

                    Socket().use { socket ->
                        socket.connect(InetSocketAddress("127.0.0.1", 19448), 5_000)
                        socket.soTimeout = 10_000
                        socket.getOutputStream().write("auth $mode ${connection.deviceId}\n".toByteArray())
                        assertEquals("ok", socket.getInputStream().bufferedReader().readLine())
                    }
                    if (route == "note") {
                        val failure = runCatching { coordinator.review(connection.id, noteId) }.exceptionOrNull()
                        assertEquals(HubIssue.AUTH, (failure as? HubFailure)?.issue)
                    } else {
                        coordinator.run()
                    }
                    assertEquals(HubIssue.AUTH.name, dao.connection()?.status)
                    assertEquals(pending, dao.pending())
                    assertTrue(dao.conflict(connection.id, noteId) != null)
                    assertEquals(beforeFailure, local.get(noteId))
                    assertEquals(2L, transport.note(origin, peer.token, epoch, noteId).memory.revision)
                    Log.i("PB026Acceptance", "Android $mode $route retained the conflict and queue for $noteId")
                } finally {
                    database.close()
                    context.deleteDatabase(name)
                }
            }
        }
    }

    @Test
    fun allOldHubResponsesStayIsolatedAfterEpochChange() = runBlocking {
        val arguments = InstrumentationRegistry.getArguments()
        assumeTrue(arguments.getString("pb026EpochMatrix") == "true")
        val origin = "https://localhost:" + checkNotNull(arguments.getString("pb026Port"))
        val firstEpoch = checkNotNull(arguments.getString("pb026Epoch")).toLong()
        val context = compose.activity.applicationContext
        val retainedId = arguments.getString("pb026RetainEpochDb")?.let { UUID.fromString(it).toString() }
        val name = "pb026-epoch-" + (retainedId ?: UUID.randomUUID()) + ".db"
        check(!context.getDatabasePath(name).exists())
        val database = Room.databaseBuilder(context, MemoryDatabase::class.java, name).build()
        val memory = MemoryRepository(database)
        val repo = SyncRepository(database)
        val transport = GatedTransport()
        val coordinator = SyncCoordinator(repo, transport)
        val live = HttpsHubTransport()
        var completed = false
        try {
            val peer = live.pair(origin, "PB026 epoch peer", pairingCode())
            assertTrue(coordinator.pair(origin, "PB026 epoch Android", pairingCode()))
            val connection = checkNotNull(database.memory().connection()).id
            suspend fun seed(noteId: String, epoch: Long, base: Long, value: String?) {
                val facts = value?.let { listOf(testFact(it)) }.orEmpty()
                val note = Memory(id = noteId, revision = base + 1, facts = facts, deleted = value == null,
                    markdown = if (value == null) "" else MemoryContract.markdownFor(facts),
                    updatedAt = Instant.now().toString())
                val op = SyncOperation(opId = UUID.randomUUID().toString(), deviceId = peer.deviceId,
                    vaultEpoch = epoch, noteId = noteId, baseRevision = base, memory = note)
                live.push(origin, peer.token, op, MemoryContract.encode(op))
            }
            for ((index, path) in listOf("note", "pull", "push", "restore").withIndex()) {
                val epoch = firstEpoch + index
                val id = "pb026-epoch-" + path
                seed(id, epoch, 0, "PB026-BASE")
                repo.enable(connection, true)
                coordinator.run()
                val local = checkNotNull(memory.get(id)).memory
                when (path) {
                    "pull" -> seed(id, epoch, 1, "PB026-OLD-PULL")
                    "push" -> memory.save(id, listOf(testFact("PB026-OLD-PUSH")), local.revision)
                    else -> {
                        memory.save(id, listOf(testFact("PB026-OLD-DRAFT")), local.revision)
                        seed(id, epoch, 1, if (path == "note") "PB026-OLD-NOTE" else null)
                        coordinator.run()
                        if (path == "restore") {
                            val review = checkNotNull(coordinator.review(connection, id))
                            coordinator.review(connection, id, Decision(review.key, Resolution.RESTORE))
                        }
                    }
                }
                val gate = Gate(path).also { transport.gate = it }
                val delayed = async(Dispatchers.IO) {
                    try {
                        if (path == "note") coordinator.review(connection, id) else coordinator.run()
                        path != "note"
                    } catch (failure: MemoryFailure) {
                        path == "note" && failure.code == ErrorCode.STALE
                    }
                }
                try {
                    val payload = withTimeout(10_000) { gate.received.await() }
                    // Discover the cleared epoch with a real pull while the original session waits to deliver.
                    assertEquals(epoch + 1, clearIsolatedHub(epoch))
                    val token = checkNotNull(transport.pairedToken)
                    val signal = try {
                        live.pull(origin, token, epoch, "0")
                        error("The old epoch pull unexpectedly succeeded")
                    } catch (failure: HubFailure) {
                        assertEquals(HubIssue.EPOCH, failure.issue)
                        assertEquals(epoch + 1, failure.result?.vaultEpoch)
                        failure
                    }
                    val lease = checkNotNull(coordinator.lease())
                    val cursor = checkNotNull(database.memory().connection()).cursor
                    repo.fail(lease, signal)
                    assertEquals(epoch + 1, database.memory().connection()?.observedEpoch)
                    if (index % 2 == 0) {
                        gate.release.complete(Unit)
                        assertTrue(delayed.await())
                        assertEquals(cursor, database.memory().connection()?.cursor)
                    }
                    repo.acceptEpoch(checkNotNull(repo.epochReview()))
                    gate.release.complete(Unit)
                    assertTrue(delayed.await())
                    assertCleared(database)
                    val reopened = Room.databaseBuilder(context, MemoryDatabase::class.java, name).build()
                    try { assertCleared(reopened) } finally { reopened.close() }
                    val digest = MessageDigest.getInstance("SHA-256").digest(payload).joinToString("") { "%02x".format(it) }
                    Log.i("PB026Acceptance", "E05 Android $path epoch=$epoch responseSha256=$digest releaseAfterClear=${index % 2 != 0}")
                } finally {
                    gate.release.complete(Unit)
                }
            }
            completed = true
        } finally {
            database.close()
            if (!completed || retainedId == null) context.deleteDatabase(name)
        }
    }

    private fun clearIsolatedHub(epoch: Long): Long = Socket().use { socket ->
        socket.connect(InetSocketAddress("127.0.0.1", 19448), 5_000)
        socket.soTimeout = 12_000
        socket.getOutputStream().write("clear $epoch\n".toByteArray(Charsets.US_ASCII))
        checkNotNull(socket.getInputStream().bufferedReader().readLine()).toLong()
    }

    @Test
    fun realPullAndCommittedPushCannotCrossClear() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("pb025Live") == "true")
        val context = compose.activity.applicationContext
        val name = "pb025-live-" + UUID.randomUUID()
        fun open() = Room.databaseBuilder(context, MemoryDatabase::class.java, name).build()

        val database = open()
        val memory = MemoryRepository(database)
        val repo = SyncRepository(database)
        val transport = GatedTransport()
        val coordinator = SyncCoordinator(repo, transport)
        val model = SyncViewModel(repo, coordinator)
        val memoryModel = MemoryViewModel(memory)
        val savedTask = SavedStateHandle()
        val task = TaskViewModel(savedTask, FirebaseLocalModelAdapter(context))
        val runId = UUID.randomUUID().toString()
        val remoteId = "remote-" + runId
        val localId = "local-" + runId
        val dao = database.memory()
        try {
            val connectionId = runBlocking {
                assertTrue(coordinator.pair(ORIGIN, "PB025 late Android", pairingCode()))
                val id = checkNotNull(dao.connection()).id
                val peer = HttpsHubTransport().pair(ORIGIN, "PB025 late seed", pairingCode())
                val fact = testFact("PB025-LIVE-REMOTE")
                val note = Memory(id = remoteId, revision = 1, markdown = MemoryContract.markdownFor(listOf(fact)),
                    facts = listOf(fact), deleted = false, updatedAt = Instant.now().toString())
                val op = SyncOperation(opId = UUID.randomUUID().toString(), deviceId = peer.deviceId,
                    vaultEpoch = 0, noteId = remoteId, baseRevision = 0, memory = note)
                HttpsHubTransport().push(ORIGIN, peer.token, op, MemoryContract.encode(op))
                memory.save("before-clear", listOf(testFact("PB025-LIVE-LOCAL")), 0)
                repo.enable(id, true)
                id
            }
            compose.setContent { PaperBridgeScreen(task, memoryModel, syncModel = model, openDiagnostics = {}) }
            compose.waitUntil(5_000) { model.summary.value.enabled }
            compose.onNodeWithText("Settings").performClick()
            checkTokenBoundary(name, savedTask, checkNotNull(transport.pairedToken))

            exerciseClear(transport, model, repo, database, "pull") { response ->
                val pull = MemoryContract.decodePullResult(response)
                assertTrue(pull.changes.any { it.noteId == remoteId })
                assertTrue(pull.nextCursor.toLong() > 0)
            }

            runBlocking {
                repo.enable(connectionId, true)
                memory.save(localId, listOf(testFact("PB025-COMMITTED-PUSH")), 0)
                repo.approve(Approval(connectionId, checkNotNull(memory.get(localId))))
            }
            compose.waitUntil(5_000) { model.summary.value.enabled }
            exerciseClear(transport, model, repo, database, "push") { response ->
                val ack = MemoryContract.decodePushResult(response)
                assertEquals(localId, ack.noteId)
                assertEquals(1L, ack.serverRevision)
            }
            val reopened = open()
            try { assertCleared(reopened) } finally { reopened.close() }
            Log.i("PB025Acceptance", "reopened database stayed clear and sync stayed disabled")
            assertEquals(TaskPhase.IDLE, task.state.value.phase)
            assertFalse(task.state.value.sdkBusy)
            assertEquals(null, task.state.value.manualTask)

        } finally {
            transport.gate?.release?.complete(Unit)
        }
    }

    private fun exerciseClear(
        transport: GatedTransport, model: SyncViewModel, repo: SyncRepository,
        database: MemoryDatabase, path: String, verifyResponse: (String) -> Unit,
    ) {
        val before = runBlocking { repo.vault() }
        val gate = Gate(path)
        transport.gate = gate
        startSync()
        val response = runBlocking { withTimeout(15_000) { gate.received.await() } }
        verifyResponse(response.toString(Charsets.UTF_8))
        val sha = MessageDigest.getInstance("SHA-256").digest(response).joinToString("") { "%02x".format(it) }
        Log.i("PB025Acceptance", "real HTTPS " + path + " status=200 bytes=" + response.size + " sha256=" + sha)
        val requests = transport.requests.get()

        compose.onNodeWithText("Saved info").performClick()
        compose.onNodeWithContentDescription("Saved info options").performScrollTo().performClick()
        compose.onNodeWithText("Delete device data").performClick()
        compose.onNodeWithText("Confirm").performClick()
        compose.waitUntil(5_000) { !model.summary.value.enabled }
        assertCleared(database)
        runBlocking {
            val after = repo.vault()
            assertEquals(before.vaultEpoch + 1, after.vaultEpoch)
            assertTrue(after.fence > before.fence + 1)
        }
        gate.release.complete(Unit)
        runBlocking { withTimeout(5_000) { gate.delivered.await() } }
        compose.waitUntil(5_000) { !model.state.value.busy }
        assertCleared(database)
        assertEquals(requests, transport.requests.get())
        Log.i("PB025Acceptance", "released real HTTPS " + path + " after clear; state stayed empty, no new requests")
    }

    private fun startSync() {
        compose.onNodeWithText("Settings").performClick()
        compose.onNodeWithText("Device sync").performClick()
        compose.onNodeWithText("Sync now").performScrollTo().performClick()
    }

    private fun checkTokenBoundary(name: String, savedTask: SavedStateHandle, token: String) {
        assertTrue(compose.onAllNodesWithText(token, substring = true).fetchSemanticsNodes().isEmpty())
        assertFalse(savedTask.keys().any { savedTask.get<Any>(it)?.toString()?.contains(token) == true })
        val extras = compose.activity.intent.extras
        assertFalse(extras?.keySet()?.any { extras.get(it)?.toString()?.contains(token) == true } == true)
        val file = compose.activity.getDatabasePath(name)
        for (part in listOf(file, file.resolveSibling(file.name + "-wal"))) {
            if (part.isFile) assertFalse(part.readBytes().toString(Charsets.ISO_8859_1).contains(token))
        }
        val log = InstrumentationRegistry.getInstrumentation().uiAutomation
            .executeShellCommand("logcat -d --uid=${Process.myUid()} -v brief")
        ParcelFileDescriptor.AutoCloseInputStream(log).bufferedReader().useLines { lines ->
            assertFalse(lines.any { token in it })
        }
        Log.i("PB025Acceptance", "test token absent from Room files, activity extras, task state, Settings and app logs")
    }

    private fun pairingCode(): String = Socket().use { socket ->
        socket.connect(InetSocketAddress("127.0.0.1", 19448), 5_000)
        socket.soTimeout = 5_000
        checkNotNull(socket.getInputStream().bufferedReader().readLine())
    }

    private class Gate(val path: String) {
        val received = CompletableDeferred<ByteArray>()
        val release = CompletableDeferred<Unit>()
        val delivered = CompletableDeferred<Unit>()
    }

    private class GatedTransport(private val live: HubTransport = HttpsHubTransport()) : HubTransport by live {
        @Volatile var gate: Gate? = null
        var pairedToken: String? = null
            private set
        val requests = AtomicInteger()

        override suspend fun pair(origin: String, name: String, code: String): PairIdentity =
            live.pair(origin, name, code).also { pairedToken = it.token }

        override suspend fun pull(origin: String, token: String, epoch: Long, cursor: String): SyncPullResult {
            requests.incrementAndGet()
            val held = gate?.takeIf { it.path == "pull" } ?: return live.pull(origin, token, epoch, cursor)
            val bytes = response(origin, "/v1/sync/pull?vaultEpoch=$epoch&after=$cursor&limit=20", token)
            val page = MemoryContract.decodePullResult(bytes.toString(Charsets.UTF_8), epoch, cursor)
            hold(held, bytes)
            return page
        }

        override suspend fun push(origin: String, token: String, operation: SyncOperation, payload: String): SyncPushResult {
            requests.incrementAndGet()
            val held = gate?.takeIf { it.path == "push" } ?: return live.push(origin, token, operation, payload)
            val bytes = response(origin, "/v1/sync/push", token, payload)
            val ack = MemoryContract.decodePushResult(bytes.toString(Charsets.UTF_8))
            assertEquals(operation.opId, ack.opId)
            assertEquals(operation.noteId, ack.noteId)
            hold(held, bytes)
            return ack
        }

        override suspend fun note(origin: String, token: String, epoch: Long, noteId: String): SyncNoteResult {
            requests.incrementAndGet()
            val held = gate?.takeIf { it.path == "note" } ?: return live.note(origin, token, epoch, noteId)
            val id = java.net.URLEncoder.encode(noteId, "UTF-8")
            val bytes = response(origin, "/v1/sync/note?vaultEpoch=$epoch&noteId=$id", token)
            val result = MemoryContract.decodeNoteResult(bytes.toString(Charsets.UTF_8))
            assertEquals(noteId, result.noteId)
            hold(held, bytes)
            return result
        }

        override suspend fun restore(origin: String, token: String, operation: SyncOperation, payload: String): SyncPushResult {
            requests.incrementAndGet()
            val held = gate?.takeIf { it.path == "restore" } ?: return live.restore(origin, token, operation, payload)
            val bytes = response(origin, "/v1/sync/restore", token, payload)
            val result = MemoryContract.decodePushResult(bytes.toString(Charsets.UTF_8))
            assertEquals(operation.opId, result.opId)
            hold(held, bytes)
            return result
        }
        private suspend fun hold(held: Gate, bytes: ByteArray) = withContext(NonCancellable) {
            held.received.complete(bytes)
            try {
                withTimeout(30_000) { held.release.await() }
            } finally {
                gate = null
                held.delivered.complete(Unit)
            }
        }

        private suspend fun response(origin: String, path: String, token: String, payload: String? = null) =
            withContext(Dispatchers.IO) {
                val connection = URI.create(origin + path).toURL().openConnection() as HttpsURLConnection
                try {
                    connection.instanceFollowRedirects = false
                    connection.connectTimeout = 6_000
                    connection.readTimeout = 8_000
                    connection.setRequestProperty("Authorization", "Bearer " + token)
                    if (payload != null) {
                        connection.requestMethod = "POST"
                        connection.setRequestProperty("Content-Type", "application/json")
                        connection.doOutput = true
                        connection.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
                    }
                    assertEquals(200, connection.responseCode)
                    connection.inputStream.use { it.readBytes() }
                } finally { connection.disconnect() }
            }
    }

    private companion object {
        const val ORIGIN = "https://localhost:19447"
    }
}

class SyncLivePersistedStateTest {
    @Test
    fun freshProcessVerifiesEpochMatrixClear() {
        val arguments = InstrumentationRegistry.getArguments()
        val id = arguments.getString("pb026RetainEpochDb")
        assumeTrue(id != null)
        val epoch = checkNotNull(arguments.getString("pb026Epoch")).toLong()
        val name = "pb026-epoch-" + UUID.fromString(checkNotNull(id)) + ".db"
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        assertTrue(context.getDatabasePath(name).isFile)
        val database = Room.databaseBuilder(context, MemoryDatabase::class.java, name).build()
        try {
            assertCleared(database)
            runBlocking {
                assertEquals(epoch, database.memory().connection()?.epoch)
                assertEquals(null, database.memory().connection()?.observedEpoch)
                assertFalse(database.memory().connection()!!.reconciled)
            }
            Log.i("PB026Acceptance", "E05 Android new process pid=${Process.myPid()} verified cleared epoch=$epoch")
        } finally {
            database.close()
            context.deleteDatabase(name)
        }
    }

    @Test
    fun processReopenKeepsClearedState() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val name = InstrumentationRegistry.getArguments().getString("pb025VerifyDb")
        assumeTrue(name != null)
        checkNotNull(name)
        assertTrue(name.matches(Regex("pb025-live-[a-f0-9-]{36}")))
        val context = instrumentation.targetContext
        assertTrue(context.getDatabasePath(name).isFile)
        val database = Room.databaseBuilder(context, MemoryDatabase::class.java, name).build()
        try {
            assertCleared(database)
            runBlocking {
                assertEquals(2L, database.memory().vault()?.vaultEpoch)
                assertTrue(database.memory().vault()!!.fence >= 4)
            }
            Log.i("PB025Acceptance", "new instrumentation process confirmed the retained clear")
        } finally {
            database.close()
        }
    }
}

private fun assertCleared(database: MemoryDatabase) = runBlocking {
    val dao = database.memory()
    database.openHelper.readableDatabase.query("SELECT COUNT(*) FROM notes").use {
        assertTrue(it.moveToFirst())
        assertEquals(0, it.getInt(0))
    }
    assertTrue(dao.projections().isEmpty())
    assertTrue(dao.pending().isEmpty())
    assertTrue(dao.observeMappings().first().isEmpty())
    assertTrue(dao.observeConflicts().first().isEmpty())
    assertEquals("0", dao.connection()?.cursor)
    assertFalse(dao.connection()!!.enabled)
}
