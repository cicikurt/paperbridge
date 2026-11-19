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
            val expected = repository.vault()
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
                val receipt = try {
                    transport.push(connection.origin, token, frozen.operation, frozen.payload)
                } catch (failure: HubFailure) {
                    currentCoroutineContext().ensureActive()
                    if (failure.issue !in setOf(HubIssue.REVIEW, HubIssue.INVALID)) throw failure
                    if (!repository.reject(lease, frozen, failure)) return
                    null
                }
                currentCoroutineContext().ensureActive()
                if (receipt != null && !repository.confirm(lease, frozen, receipt)) return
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
