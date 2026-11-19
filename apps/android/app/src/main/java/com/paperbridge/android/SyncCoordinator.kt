package com.paperbridge.android

import java.util.UUID
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

internal class SyncCoordinator(
    private val repository: SyncRepository,
    private val transport: HubTransport = HttpsHubTransport(),
    private val tokens: HubTokenStore = HubTokenStore(),
) {
    private val session = Mutex()
    private val active = AtomicReference<SyncLease>()

    fun lease(): SyncLease? = active.get()

    suspend fun interrupt(lease: SyncLease) = repository.end(lease)

    suspend fun pair(origin: String, name: String, code: String): Boolean {
        if (!session.tryLock()) return false
        try {
            val expected = repository.pairingBaseline()
            val normalized = hubOrigin(origin)
            val saved = withTimeoutOrNull(25_000L) {
                val identity = transport.pair(normalized, name, code)
                transport.device(normalized, identity.token, identity.deviceId)
                val connection = withContext(Dispatchers.IO) {
                    tokens.protect(UUID.randomUUID().toString(), normalized, identity)
                }
                repository.pair(connection, expected)
                true
            }
            return saved ?: throw HubFailure(HubIssue.TIMEOUT)
        } finally {
            session.unlock()
        }
    }

    suspend fun review(connectionId: String, noteId: String, decision: Decision? = null): ConflictReview? {
        if (!session.tryLock()) throw HubFailure(HubIssue.REVIEW)
        var lease: SyncLease? = null
        try {
            val progress = repository.begin() ?: throw HubFailure(HubIssue.REVIEW)
            val current = progress.lease
            lease = current
            active.set(current)
            val live = progress.connection
            if (live.id != connectionId || !live.reconciled) throw MemoryFailure(ErrorCode.STALE)
            try {
                val response = withTimeoutOrNull(25_000) {
                    val token = withContext(Dispatchers.IO) { tokens.open(live) }
                    val outstanding = repository.pendingReview(current, noteId)
                    if (outstanding != null) {
                        if (decision != null) throw MemoryFailure(ErrorCode.STALE)
                        if (!send(current, live, token, outstanding)) throw MemoryFailure(ErrorCode.STALE)
                    }
                    val remote = transport.note(live.origin, token, checkNotNull(live.epoch), noteId)
                    currentCoroutineContext().ensureActive()
                    val comparison = if (decision == null) repository.compare(current, remote)
                    else {
                        repository.resolve(current, remote, decision)
                        null
                    }
                    listOf(comparison)
                } ?: throw HubFailure(HubIssue.TIMEOUT)
                return response.single()
            } catch (failure: HubFailure) {
                if (failure.issue != HubIssue.REVIEW) repository.fail(current, failure)
                throw failure
            }
        } finally {
            try {
                withContext(NonCancellable) { lease?.let { repository.end(it) } }
            } finally {
                active.set(null)
                session.unlock()
            }
        }
    }

    private suspend fun send(lease: SyncLease, connection: HubConnection, token: String, frozen: FrozenMemory): Boolean {
        val receipt = try {
            if (frozen.kind == "restore") transport.restore(connection.origin, token, frozen.operation, frozen.payload)
            else transport.push(connection.origin, token, frozen.operation, frozen.payload)
        } catch (failure: HubFailure) {
            currentCoroutineContext().ensureActive()
            if (failure.issue !in setOf(HubIssue.REVIEW, HubIssue.INVALID)) throw failure
            return repository.reject(lease, frozen, failure)
        }
        currentCoroutineContext().ensureActive()
        return repository.confirm(lease, frozen, receipt)
    }

    suspend fun run() {
        if (!session.tryLock()) return
        var lease: SyncLease? = null
        try {
            val progress = repository.begin() ?: return
            lease = progress.lease
            active.set(lease)
            try {
                val finished = withTimeoutOrNull(35_000L) {
                    val token = withContext(Dispatchers.IO) { tokens.open(progress.connection) }
                    exchange(progress.lease, token)
                    true
                }
                if (finished == null) repository.fail(lease, HubFailure(HubIssue.TIMEOUT))
            } catch (failure: HubFailure) {
                repository.fail(lease, failure)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                repository.fail(lease, HubFailure(HubIssue.STORAGE))
            }
        } finally {
            try {
                withContext(NonCancellable) { lease?.let { repository.end(it) } }
            } finally {
                active.set(null)
                session.unlock()
            }
        }
    }

    private suspend fun exchange(lease: SyncLease, token: String) {
        var used = 0
        var probed = false
        while (used < 12) {
            currentCoroutineContext().ensureActive()
            val connection = repository.current(lease) ?: return
            val frozen = if (connection.reconciled && used < 11) repository.next(lease) else null
            if (frozen != null) {
                used++
                if (!send(lease, connection, token, frozen)) return
            }

            var epoch = connection.epoch ?: 0
            used++
            val page = try {
                transport.pull(connection.origin, token, epoch, connection.cursor)
            } catch (failure: HubFailure) {
                currentCoroutineContext().ensureActive()
                val actual = failure.result?.vaultEpoch
                if (failure.issue != HubIssue.EPOCH || actual == null || actual == epoch ||
                    connection.epoch != null || connection.cursor != "0" || probed || used >= 12
                ) throw failure
                probed = true
                epoch = actual
                used++
                transport.pull(connection.origin, token, epoch, "0")
            }
            currentCoroutineContext().ensureActive()
            if (!repository.applyPage(lease, epoch, connection.cursor, page)) return
            if (connection.reconciled && frozen == null && !page.hasMore) {
                repository.caughtUp(lease)
                return
            }
        }
    }
}
