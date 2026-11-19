package com.paperbridge.android

import android.os.ParcelFileDescriptor
import android.os.Process
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.SavedStateHandle
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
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
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test

class SyncLiveResponseTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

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
            compose.onNodeWithText("设置").performClick()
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

        compose.onNodeWithText("记忆").performClick()
        compose.onNodeWithText("清空本机记忆").performScrollTo().performClick()
        compose.onNodeWithText("确认").performClick()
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
        compose.onNodeWithText("设置").performClick()
        compose.onNodeWithText("立即同步").performScrollTo().performClick()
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
