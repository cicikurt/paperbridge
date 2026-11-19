package com.paperbridge.android

import androidx.room.withTransaction
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.combine

internal data class SyncLease(val connectionId: String, val generation: Long, val fence: Long)
internal data class SyncProgress(val connection: HubConnection, val lease: SyncLease)
internal data class FrozenMemory(val operation: SyncOperation, val payload: String, val kind: String = "push")
internal data class Approval(val connectionId: String, val note: StoredMemory)
internal data class LocalVersion(val id: String, val revision: Long)
internal data class EpochReview(
    val connectionId: String, val generation: Long, val epoch: Long, val observed: Long,
    val scope: List<LocalVersion>,
)
internal data class ReviewKey(
    val connectionId: String, val generation: Long, val noteId: String, val localRevision: Long,
    val epoch: Long, val hubRevision: Long, val deleted: Boolean,
)
internal data class ConflictReview(
    val key: ReviewKey, val local: StoredMemory?, val remote: SyncNoteResult, val approved: Boolean,
)
internal enum class Resolution { ADOPT, PUBLISH, MERGE, DELETE, RESTORE }
internal data class Decision(
    val key: ReviewKey, val choice: Resolution, val facts: List<Fact>? = null, val approve: Boolean = false,
    val replacement: Pair<FactKey, String>? = null,
)

internal fun PendingMemory.freeze(connection: HubConnection, basis: Long): FrozenMemory {
    val operation = SyncOperation(opId = opId, deviceId = connection.deviceId,
        vaultEpoch = checkNotNull(connection.epoch), noteId = noteId,
        baseRevision = basis, memory = MemoryContract.decodeMemory(payload))
    val encoded = MemoryContract.encode(operation)
    if (encoded.toByteArray().size > HUB_PUSH_BYTES) throw MemoryFailure(ErrorCode.INVALID_INPUT)
    return FrozenMemory(operation, encoded, kind)
}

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
    val observedEpoch: Long? = null,
    val tombstones: List<NoteSync> = emptyList(),
) {
    val blocked: Boolean get() = issue in setOf(
        HubIssue.AUTH, HubIssue.EPOCH, HubIssue.PROTOCOL, HubIssue.FORBIDDEN, HubIssue.INVALID,
    )
}

internal class SyncRepository(private val database: MemoryDatabase) {
    private val dao = database.memory()
    val summary = combine(dao.observeConnection(), dao.observePending(), dao.observeMappings(), dao.observeConflicts(),
        dao.observeTombstones()) { connection, pending, mappings, conflicts, tombstones ->
        if (connection == null) HubSummary() else HubSummary(
            connectionId = connection.id,
            origin = connection.origin,
            enabled = connection.enabled,
            issue = when {
                connection.observedEpoch != null -> HubIssue.EPOCH
                Instant.parse(connection.expiresAt) <= Instant.now() -> HubIssue.AUTH
                connection.status in listOf("", "CAUGHT_UP") -> null
                else -> HubIssue.valueOf(connection.status)
            },
            caughtUp = connection.status == "CAUGHT_UP",
            retryAt = connection.retryAt,
            queued = pending.filter { it.connectionId == connection.id }.map { it.noteId }.toSet(),
            approved = mappings.filter { it.connectionId == connection.id }.map { it.noteId }.toSet(),
            conflicts = conflicts.filter { it.connectionId == connection.id }.associateBy { it.noteId },
            observedEpoch = connection.observedEpoch,
            tombstones = tombstones.filter { row -> row.connectionId == connection.id &&
                conflicts.none { it.connectionId == connection.id && it.noteId == row.noteId } },
        )
    }

    suspend fun vault(): VaultMeta = dao.vault() ?: VaultMeta(vaultEpoch = 0)

    suspend fun pairingBaseline(): VaultMeta = database.withTransaction {
        if (dao.connection()?.observedEpoch != null) throw HubFailure(HubIssue.EPOCH)
        vault()
    }

    suspend fun pair(connection: HubConnection, expected: VaultMeta) = database.withTransaction {
        currentCoroutineContext().ensureActive()
        if (vault() != expected || dao.connection()?.observedEpoch != null) throw HubFailure(HubIssue.STORAGE)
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
        if (connection.observedEpoch != null || (connection.epoch != null && !connection.reconciled))
            throw MemoryFailure(ErrorCode.STALE)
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
                return@withTransaction row.frozen()
            }
            val mapping = checkNotNull(dao.mapping(connection.id, row.noteId))
            val frozen = try {
                row.freeze(connection, row.baseRevision ?: mapping.hubRevision)
            } catch (_: MemoryFailure) {
                null
            }
            if (frozen == null) {
                dao.putConflict(SyncConflict(connection.id, row.noteId, HubIssue.INVALID.name,
                    row.opId, null, mapping.hubRevision, null))
                continue
            }
            dao.removeOperation(row.opId)
            dao.putPending(row.copy(stage = "FROZEN", payload = frozen.payload))
            return@withTransaction frozen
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
            val mapping = dao.mapping(connection.id, op.noteId)
            if (receipt.serverRevision >= (mapping?.hubRevision ?: 0))
                dao.putMapping(NoteSync(connection.id, op.noteId, receipt.serverRevision,
                    op.memory.revision, connection.deviceId))
            dao.removeOperation(op.opId)
            val conflict = dao.conflict(connection.id, op.noteId)
            if (conflict?.resolutionOpId == op.opId) {
                val latest = maxOf(conflict.hubRevision, mapping?.hubRevision ?: 0)
                if (dao.note(op.noteId)?.revision == op.memory.revision && latest <= receipt.serverRevision)
                    dao.removeConflict(connection.id, op.noteId)
                else dao.putConflict(conflict.copy(resolutionOpId = null))
            }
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
            val prior = dao.conflict(connection.id, op.noteId)
            dao.removeOperation(op.opId)
            dao.putConflict(SyncConflict(connection.id, op.noteId, failure.issue.name, op.opId,
                prior?.candidate, maxOf(prior?.hubRevision ?: 0, result?.currentRevision ?: op.baseRevision),
                prior?.updatedBy, prior?.resolutionOpId?.takeUnless { it == op.opId }))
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
        val observed = failure.result?.vaultEpoch
        if (failure.issue == HubIssue.EPOCH && observed != null && connection.epoch != null && observed != connection.epoch) {
            val vault = vault()
            dao.putConnection(connection.copy(status = HubIssue.EPOCH.name, observedEpoch = observed,
                enabled = false, retryCount = 0, retryAt = 0))
            dao.putVault(vault.copy(fence = vault.fence + 1))
            return@withTransaction
        }
        val retryable = failure.issue in setOf(HubIssue.NETWORK, HubIssue.TLS, HubIssue.TIMEOUT, HubIssue.RATE)
        val next = (connection.retryCount + 1).coerceAtMost(10)
        val now = System.currentTimeMillis()
        val retry = if (retryable) maxOf(now + (1000L shl next.coerceAtMost(8)), failure.retryAt) else 0
        dao.putConnection(connection.copy(status = failure.issue.name, retryCount = next, retryAt = retry))
    }

    suspend fun epochReview(): EpochReview? = database.withTransaction {
        dao.connection()?.let { epochReview(it) }
    }

    private suspend fun epochReview(connection: HubConnection): EpochReview? {
        return EpochReview(connection.id, vault().vaultEpoch, connection.epoch ?: return null,
            connection.observedEpoch ?: return null, dao.associatedNotes(connection.id))
    }

    suspend fun acceptEpoch(review: EpochReview) = database.withTransaction {
        val connection = dao.connection() ?: throw MemoryFailure(ErrorCode.STALE)
        if (epochReview(connection) != review) throw MemoryFailure(ErrorCode.STALE)
        dao.removeAssociatedNotes(connection.id)
        dao.removeConnectionOperations(connection.id)
        dao.removeConnectionConflicts(connection.id)
        dao.removeMappings(connection.id)
        val vault = vault()
        dao.putVault(vault.copy(vaultEpoch = vault.vaultEpoch + 1, fence = vault.fence + 1))
        dao.putConnection(connection.copy(epoch = review.observed, observedEpoch = null,
            cursor = "0", reconciled = false, enabled = false, status = "", retryAt = 0, retryCount = 0))
    }

    suspend fun pendingReview(lease: SyncLease, noteId: String): FrozenMemory? = database.withTransaction {
        val connection = active(lease) ?: throw MemoryFailure(ErrorCode.STALE)
        if (!connection.reconciled || (dao.conflict(connection.id, noteId) == null &&
            !(dao.note(noteId)?.deleted == true && dao.mapping(connection.id, noteId) != null)))
            throw MemoryFailure(ErrorCode.STALE)
        dao.pending(connection.id, noteId).firstOrNull { it.stage == "FROZEN" }?.frozen()
    }

    suspend fun compare(lease: SyncLease, remote: SyncNoteResult): ConflictReview = database.withTransaction {
        val connection = active(lease) ?: throw MemoryFailure(ErrorCode.STALE)
        val conflict = dao.conflict(connection.id, remote.noteId)
        val local = dao.note(remote.noteId)?.toStoredMemory()
        val mapping = dao.mapping(connection.id, remote.noteId)
        if ((conflict == null && !(local?.memory?.deleted == true && mapping != null)) ||
            conflict?.resolutionOpId != null || connection.epoch != remote.vaultEpoch)
            throw MemoryFailure(ErrorCode.STALE)
        ConflictReview(reviewKey(lease, remote, local), local, remote, mapping != null)
    }

    suspend fun resolve(lease: SyncLease, remote: SyncNoteResult, decision: Decision) = database.withTransaction {
        val connection = active(lease) ?: throw MemoryFailure(ErrorCode.STALE)
        val id = remote.noteId
        val conflict = dao.conflict(connection.id, id)
        val local = dao.note(id)?.toStoredMemory()
        val mapping = dao.mapping(connection.id, id)
        val hub = remote.memory
        if ((conflict == null && !(local?.memory?.deleted == true && mapping != null)) ||
            conflict?.resolutionOpId != null || connection.epoch != remote.vaultEpoch ||
            decision.key != reviewKey(lease, remote, local) ||
            hub.revision < maxOf(conflict?.hubRevision ?: 0, mapping?.hubRevision ?: 0) ||
            dao.pending(connection.id, id).any { it.stage == "FROZEN" })
            throw MemoryFailure(ErrorCode.STALE)
        val revision = (local?.memory?.revision ?: 0) + 1
        val deleteContent = decision.choice == Resolution.DELETE || (decision.choice == Resolution.ADOPT && hub.deleted)
        if (deleteContent) dao.removeUnsent(id) else dao.removeReviewIntents(connection.id, id)
        if (decision.choice == Resolution.ADOPT) {
            dao.writeNote(hub.copy(revision = revision), remoteSources(local, hub))
            dao.putMapping(NoteSync(connection.id, id, hub.revision, revision, remote.updatedBy))
            dao.removeConflict(connection.id, id)
        } else {
            val restore = decision.choice == Resolution.RESTORE
            val deleted = decision.choice == Resolution.DELETE
            if (restore != hub.deleted || (mapping == null && !decision.approve))
                throw MemoryFailure(ErrorCode.INVALID_INPUT)
            val replacement = decision.replacement
            if (replacement != null && (!restore || decision.facts != null || replacement.second.isBlank()))
                throw MemoryFailure(ErrorCode.INVALID_INPUT)
            val facts = when {
                deleted -> emptyList()
                replacement != null -> listOf(confirmedFact(replacement.first, Subject.self, replacement.second.trim()))
                else -> decision.facts ?: local?.memory?.takeUnless { it.deleted }?.facts
                    ?: throw MemoryFailure(ErrorCode.INVALID_INPUT)
            }
            if (decision.facts != null) {
                val originals = local?.memory?.facts.orEmpty() + hub.facts
                if ((decision.choice != Resolution.MERGE && !restore) || !facts.all { fact ->
                    originals.any { it.copy(value = fact.value,
                        confirmed = it.value == fact.value && it.confirmed) == fact }
                }) throw MemoryFailure(ErrorCode.INVALID_INPUT)
            }
            val note = Memory(id = id, revision = revision, deleted = deleted, facts = facts,
                markdown = if (deleted) "" else MemoryContract.markdownFor(facts), updatedAt = Instant.now().toString())
            val op = PendingMemory(id, UUID.randomUUID().toString(), connection.id, "PENDING",
                MemoryContract.encode(note), if (restore) "restore" else "push", hub.revision)
            op.freeze(connection, hub.revision)
            val sources = remoteSources(local, hub) + local?.sourceDevices.orEmpty()
            dao.writeNote(note, sources.filterKeys { source -> facts.any { it.source.id == source } })
            if (mapping == null) dao.putMapping(NoteSync(connection.id, id, hub.revision, 0, null))
            dao.putPending(op)
            dao.putConflict((conflict ?: SyncConflict(connection.id, id, HubIssue.REVIEW.name, null, null,
                hub.revision, remote.updatedBy)).copy(hubRevision = hub.revision, resolutionOpId = op.opId))
        }
        if (deleteContent) dao.removeCandidate(id)
    }

    private fun reviewKey(lease: SyncLease, remote: SyncNoteResult, local: StoredMemory?) = ReviewKey(
        lease.connectionId, lease.generation, remote.noteId, local?.memory?.revision ?: 0,
        remote.vaultEpoch, remote.memory.revision, remote.memory.deleted,
    )

    private fun PendingMemory.frozen() = FrozenMemory(MemoryContract.decodeSync(payload), payload, kind)

    private suspend fun active(lease: SyncLease): HubConnection? {
        val connection = dao.connection()?.takeIf {
            it.id == lease.connectionId && it.enabled && it.observedEpoch == null
        } ?: return null
        val vault = vault()
        return connection.takeIf { vault.vaultEpoch == lease.generation && vault.fence == lease.fence }
    }

    private suspend fun matchesFrozen(connection: HubConnection, frozen: FrozenMemory): Boolean {
        val op = frozen.operation
        val row = dao.operation(op.opId)
        return row?.stage == "FROZEN" && row.connectionId == connection.id && row.noteId == op.noteId &&
            row.payload == frozen.payload && row.kind == frozen.kind &&
            op.vaultEpoch == connection.epoch && op.deviceId == connection.deviceId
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
                    remote.revision, change.updatedBy, conflict?.resolutionOpId))
            }
            return
        }

        val localRev = (old?.memory?.revision ?: 0) + 1
        dao.writeNote(remote.copy(revision = localRev), remoteSources(old, remote))
        if (remote.deleted) {
            dao.removeUnsent(id)
            dao.removeCandidate(id)
        }
        dao.putMapping(NoteSync(connection.id, id, remote.revision, localRev, change.updatedBy))
    }

    private fun remoteSources(old: StoredMemory?, remote: Memory): Map<String, String?> {
        val oldSources = old?.memory?.facts.orEmpty().map { it.source.id }.toSet()
        val deviceBySource = old?.sourceDevices.orEmpty()
        return remote.facts.map { it.source.id }.distinct()
            .filter { it in deviceBySource || it !in oldSources }
            .associateWith { deviceBySource[it] }
    }

    private fun blocked(connection: HubConnection): Boolean =
        Instant.parse(connection.expiresAt) <= Instant.now() ||
            connection.status in listOf("AUTH", "EPOCH", "FORBIDDEN", "PROTOCOL", "INVALID")
}
