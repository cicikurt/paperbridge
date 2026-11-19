package com.paperbridge.android

import androidx.room.withTransaction
import java.time.Instant
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.combine

internal data class SyncLease(val connectionId: String, val generation: Long, val fence: Long)
internal data class SyncProgress(val connection: HubConnection, val lease: SyncLease)
internal data class FrozenMemory(val operation: SyncOperation, val payload: String)
internal data class Approval(val connectionId: String, val note: StoredMemory)

internal data class HubSummary(
    val connectionId: String? = null,
    val origin: String = "",
    val enabled: Boolean = false,
    val issue: HubIssue? = null,
    val caughtUp: Boolean = false,
    val retryAt: Long = 0,
    val queued: Set<String> = emptySet(),
    val approved: Set<String> = emptySet(),
    val conflicts: Map<String, SyncConflict> = emptyMap(),
) {
    val blocked: Boolean get() = issue in setOf(
        HubIssue.AUTH, HubIssue.EPOCH, HubIssue.PROTOCOL, HubIssue.FORBIDDEN, HubIssue.INVALID,
    )
}

internal class SyncRepository(private val database: MemoryDatabase) {
    private val dao = database.memory()
    val summary = combine(dao.observeConnection(), dao.observePending(), dao.observeMappings(), dao.observeConflicts()) {
            connection, pending, mappings, conflicts ->
        if (connection == null) HubSummary() else HubSummary(
            connectionId = connection.id,
            origin = connection.origin,
            enabled = connection.enabled,
            issue = when {
                Instant.parse(connection.expiresAt) <= Instant.now() -> HubIssue.AUTH
                connection.status in listOf("", "CAUGHT_UP") -> null
                else -> HubIssue.valueOf(connection.status)
            },
            caughtUp = connection.status == "CAUGHT_UP",
            retryAt = connection.retryAt,
            queued = pending.filter { it.connectionId == connection.id }.map { it.noteId }.toSet(),
            approved = mappings.filter { it.connectionId == connection.id }.map { it.noteId }.toSet(),
            conflicts = conflicts.filter { it.connectionId == connection.id }.associateBy { it.noteId },
        )
    }

    suspend fun vault(): VaultMeta = dao.vault() ?: VaultMeta(vaultEpoch = 0)

    suspend fun pair(connection: HubConnection, expected: VaultMeta) = database.withTransaction {
        currentCoroutineContext().ensureActive()
        if (vault() != expected) throw HubFailure(HubIssue.STORAGE)
        dao.putConnection(connection)
        dao.putVault(expected.copy(fence = expected.fence + 1))
    }

    suspend fun enable(connectionId: String, enabled: Boolean) = database.withTransaction {
        val connection = dao.connection()?.takeIf { it.id == connectionId } ?: return@withTransaction
        if (enabled && blocked(connection)) return@withTransaction
        val vault = vault()
        dao.putConnection(connection.copy(enabled = enabled))
        dao.putVault(vault.copy(fence = vault.fence + 1))
    }

    suspend fun approve(approval: Approval) = database.withTransaction {
        val connection = dao.connection()?.takeIf { it.id == approval.connectionId }
            ?: throw MemoryFailure(ErrorCode.STALE)
        val expected = approval.note.memory
        val memory = dao.note(expected.id)?.toStoredMemory()?.memory
        if (memory != expected || memory.deleted) throw MemoryFailure(ErrorCode.CONFLICT)
        if (dao.conflict(connection.id, memory.id) != null) throw MemoryFailure(ErrorCode.CONFLICT)
        if (dao.mapping(connection.id, memory.id) == null) {
            dao.putMapping(NoteSync(connection.id, memory.id, 0, 0, null))
            dao.removeUnsent(memory.id)
            dao.enqueue(memory, connection.id)
        }
    }

    suspend fun begin(): SyncProgress? = database.withTransaction {
        currentCoroutineContext().ensureActive()
        val connection = dao.connection()?.takeIf { it.enabled } ?: return@withTransaction null
        if (Instant.parse(connection.expiresAt) <= Instant.now()) {
            dao.putConnection(connection.copy(status = HubIssue.AUTH.name, retryAt = 0))
            return@withTransaction null
        }
        if (blocked(connection) || connection.retryAt > System.currentTimeMillis()) return@withTransaction null
        val vault = vault()
        val next = vault.copy(fence = vault.fence + 1)
        dao.putVault(next)
        SyncProgress(connection, SyncLease(connection.id, next.vaultEpoch, next.fence))
    }

    suspend fun end(lease: SyncLease) = database.withTransaction {
        if (active(lease) != null) {
            val vault = vault()
            dao.putVault(vault.copy(fence = vault.fence + 1))
        }
    }

    suspend fun current(lease: SyncLease): HubConnection? = database.withTransaction { active(lease) }

    suspend fun next(lease: SyncLease): FrozenMemory? = database.withTransaction {
        val connection = active(lease)?.takeIf { it.reconciled && it.epoch != null } ?: return@withTransaction null
        while (true) {
            val row = dao.nextPending(connection.id) ?: break
            if (row.stage == "FROZEN") {
                return@withTransaction FrozenMemory(MemoryContract.decodeSync(row.payload), row.payload)
            }
            val memory = MemoryContract.decodeMemory(row.payload)
            val mapping = checkNotNull(dao.mapping(connection.id, row.noteId))
            val operation = SyncOperation(opId = row.opId, deviceId = connection.deviceId,
                vaultEpoch = checkNotNull(connection.epoch), noteId = row.noteId,
                baseRevision = mapping.hubRevision, memory = memory)
            val payload = try {
                MemoryContract.encode(operation).takeIf { it.toByteArray().size <= HUB_PUSH_BYTES }
            } catch (_: MemoryFailure) {
                null
            }
            if (payload == null) {
                dao.putConflict(SyncConflict(connection.id, row.noteId, HubIssue.INVALID.name,
                    row.opId, null, mapping.hubRevision, null))
                continue
            }
            dao.removeOperation(row.opId)
            dao.putPending(row.copy(stage = "FROZEN", payload = payload))
            return@withTransaction FrozenMemory(operation, payload)
        }
        null
    }

    suspend fun confirm(lease: SyncLease, frozen: FrozenMemory, receipt: SyncPushResult): Boolean =
        database.withTransaction {
            val connection = active(lease) ?: return@withTransaction false
            val op = frozen.operation
            if (!matchesFrozen(connection, frozen)) return@withTransaction false
            if (!receipt.ok || receipt.opId != op.opId || receipt.noteId != op.noteId ||
                receipt.vaultEpoch != op.vaultEpoch || receipt.serverRevision != op.baseRevision + 1 ||
                (receipt.changeSeq.toLongOrNull() ?: 0) <= 0
            ) throw HubFailure(HubIssue.PROTOCOL)
            dao.putMapping(NoteSync(connection.id, op.noteId, receipt.serverRevision,
                op.memory.revision, connection.deviceId))
            dao.removeOperation(op.opId)
            dao.putConnection(connection.copy(retryCount = 0, retryAt = 0, status = ""))
            true
        }

    suspend fun reject(lease: SyncLease, frozen: FrozenMemory, failure: HubFailure): Boolean =
        database.withTransaction {
            val connection = active(lease) ?: return@withTransaction false
            if (!matchesFrozen(connection, frozen)) return@withTransaction false
            val op = frozen.operation
            val result = failure.result
            if (result != null && (result.opId != op.opId || result.noteId != op.noteId || result.currentRevision == null)) {
                throw HubFailure(HubIssue.PROTOCOL)
            }
            dao.putConflict(SyncConflict(connection.id, op.noteId, failure.issue.name, op.opId,
                null, result?.currentRevision ?: op.baseRevision, null))
            true
        }

    suspend fun applyPage(lease: SyncLease, requestedEpoch: Long, after: String, page: SyncPullResult): Boolean =
        database.withTransaction {
            val connection = active(lease) ?: return@withTransaction false
            if (connection.cursor != after || (connection.epoch != null && connection.epoch != requestedEpoch) ||
                page.vaultEpoch != requestedEpoch
            ) return@withTransaction false
            for (change in page.changes) applyChange(connection, change)
            dao.putConnection(connection.copy(epoch = page.vaultEpoch, cursor = page.nextCursor,
                reconciled = connection.reconciled || !page.hasMore, retryCount = 0, retryAt = 0, status = ""))
            true
        }

    suspend fun caughtUp(lease: SyncLease) = database.withTransaction {
        active(lease)?.let { dao.putConnection(it.copy(status = "CAUGHT_UP", retryCount = 0, retryAt = 0)) }
    }

    suspend fun fail(lease: SyncLease, failure: HubFailure) = database.withTransaction {
        val connection = active(lease) ?: return@withTransaction
        val retryable = failure.issue in setOf(HubIssue.NETWORK, HubIssue.TLS, HubIssue.TIMEOUT, HubIssue.RATE)
        val next = (connection.retryCount + 1).coerceAtMost(10)
        val now = System.currentTimeMillis()
        val retry = if (retryable) maxOf(now + (1000L shl next.coerceAtMost(8)), failure.retryAt) else 0
        dao.putConnection(connection.copy(status = failure.issue.name, retryCount = next, retryAt = retry))
    }

    private suspend fun active(lease: SyncLease): HubConnection? {
        val connection = dao.connection()?.takeIf { it.id == lease.connectionId && it.enabled } ?: return null
        val vault = vault()
        return connection.takeIf { vault.vaultEpoch == lease.generation && vault.fence == lease.fence }
    }

    private suspend fun matchesFrozen(connection: HubConnection, frozen: FrozenMemory): Boolean {
        val op = frozen.operation
        val row = dao.operation(op.opId)
        return row?.stage == "FROZEN" && row.connectionId == connection.id && row.noteId == op.noteId &&
            row.payload == frozen.payload && op.vaultEpoch == connection.epoch && op.deviceId == connection.deviceId
    }

    private suspend fun applyChange(connection: HubConnection, change: SyncChange) {
        val id = change.noteId
        val remote = change.memory
        val mapping = dao.mapping(connection.id, id)
        if (remote.revision <= (mapping?.hubRevision ?: 0)) return

        val old = dao.note(id)?.toStoredMemory()
        val conflict = dao.conflict(connection.id, id)
        if (conflict != null || dao.pending(connection.id, id).isNotEmpty() ||
            (old != null && (mapping == null || mapping.localRevision != old.memory.revision))
        ) {
            if (conflict == null || remote.revision >= conflict.hubRevision) {
                dao.putConflict(SyncConflict(connection.id, id, conflict?.reason ?: HubIssue.REVIEW.name,
                    conflict?.opId, remote.takeUnless { old?.memory?.deleted == true }?.let(MemoryContract::encode),
                    remote.revision, change.updatedBy))
            }
            return
        }

        val localRev = (old?.memory?.revision ?: 0) + 1
        val oldSources = old?.memory?.facts.orEmpty().map { it.source.id }.toSet()
        val deviceBySource = old?.sourceDevices.orEmpty()
        val sources = remote.facts.map { it.source.id }.distinct()
            .filter { it in deviceBySource || it !in oldSources }
            .associateWith { deviceBySource[it] }
        dao.writeNote(remote.copy(revision = localRev), sources)
        dao.putMapping(NoteSync(connection.id, id, remote.revision, localRev, change.updatedBy))
    }

    private fun blocked(connection: HubConnection): Boolean =
        Instant.parse(connection.expiresAt) <= Instant.now() ||
            connection.status in listOf("AUTH", "EPOCH", "FORBIDDEN", "PROTOCOL", "INVALID")
}
