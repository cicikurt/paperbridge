package com.paperbridge.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal data class SyncUiState(
    val busy: Boolean = false, val message: String? = null,
    val review: ConflictReview? = null, val epochReview: EpochReview? = null,
)

internal class SyncViewModel(
    private val repository: SyncRepository,
    private val coordinator: SyncCoordinator,
) : ViewModel() {
    private val mutableState = MutableStateFlow(SyncUiState())
    val state = mutableState.asStateFlow()
    val summary = repository.summary.onEach { summary ->
        if (summary.observedEpoch != null)
            mutableState.update { it.copy(review = null) }
    }.catch {
        show("Could not read sync settings. Reopen PaperBridge.")
    }.stateIn(viewModelScope, SharingStarted.Eagerly, HubSummary())
    private var foreground = false
    private var network: Job? = null

    fun enterForeground() { foreground = true }

    fun leaveForeground() {
        foreground = false
        cancelSync()
    }

    fun cancelSync() {
        val job = network?.takeIf { it.isActive } ?: return
        val lease = coordinator.lease()
        job.cancel()
        if (lease != null) save { coordinator.interrupt(lease) }
    }

    fun pair(origin: String, name: String, code: String) = start {
        try {
            if (coordinator.pair(origin, name, code)) show("Paired. Choose whether to receive information from the service.")
        } catch (failure: HubFailure) {
            show(if (failure.issue == HubIssue.INPUT) "Enter a valid HTTPS address, device name, and one-time code."
                else failure.issue.message() + " Check the service’s device list, then create a new pairing code.")
        } catch (error: CancellationException) {
            show("Pairing was interrupted. Check the service’s device list, then create a new pairing code.")
            throw error
        } catch (_: Exception) {
            show("Could not save the connection. Check the service’s device list, then create a new pairing code.")
        }
    }

    fun sync() = start { coordinator.run() }

    fun review(conflict: SyncConflict) = start {
        mutableState.update { it.copy(review = coordinator.review(conflict.connectionId, conflict.noteId)) }
    }

    fun resolve(decision: Decision) = start {
        coordinator.review(decision.key.connectionId, decision.key.noteId, decision)
        mutableState.update { it.copy(review = null) }
        show(if (decision.choice == Resolution.ADOPT) "Switched to the service version." else "Choice saved. Sync to confirm.")
    }

    fun closeReview() {
        if (state.value.busy) cancelSync()
        mutableState.update { it.copy(review = null) }
    }

    fun previewEpoch() = save {
        mutableState.update { it.copy(epochReview = repository.epochReview()) }
    }

    fun dismissEpoch() {
        mutableState.update { it.copy(epochReview = null) }
    }

    fun acceptEpoch(review: EpochReview) = save {
        cancelSync()
        repository.acceptEpoch(review)
        mutableState.update { it.copy(review = null, epochReview = null) }
        show("Old synced copies removed. Enable receiving before you sync again.")
    }

    fun enable(id: String, enabled: Boolean) {
        if (!enabled) cancelSync()
        save { repository.enable(id, enabled) }
    }

    fun approve(approval: Approval) = save {
        repository.approve(approval)
        show("Approved. Sync to send.")
    }

    private fun start(block: suspend () -> Unit) {
        if (!foreground || network?.isActive == true || state.value.busy) return
        mutableState.update { it.copy(busy = true, message = null) }
        network = viewModelScope.launch {
            try {
                block()
            } catch (error: CancellationException) {
                throw error
            } catch (failure: HubFailure) {
                if (failure.issue == HubIssue.EPOCH || failure.issue == HubIssue.REVIEW)
                    mutableState.update { it.copy(review = null) }
                show(if (failure.issue == HubIssue.PROTOCOL) "This sync service returned an unsupported response. Check its version."
                    else failure.issue.message())
            } catch (_: MemoryFailure) {
                mutableState.update { it.copy(review = null) }
                show("One of the versions changed. Refresh and review your choice again.")
            } catch (_: Exception) {
                show("Could not save sync status. Try again.")
            } finally {
                mutableState.update { it.copy(busy = false) }
            }
        }
    }

    private fun save(block: suspend () -> Unit) {
        viewModelScope.launch {
            try {
                block()
            } catch (error: CancellationException) {
                throw error
            } catch (_: MemoryFailure) {
                mutableState.update { it.copy(epochReview = null) }
                show("The entry or connection changed. Review it again before confirming.")
            } catch (_: Exception) {
                show("Could not save sync settings. Try again.")
            }
        }
    }

    private fun show(message: String) = mutableState.update { it.copy(message = message) }
}

internal fun HubIssue.message(): String = when (this) {
    HubIssue.INPUT -> "Check the sync address and pairing information."
    HubIssue.NETWORK -> "The sync service is unavailable."
    HubIssue.TLS -> "Could not verify the service’s HTTPS certificate or hostname."
    HubIssue.TIMEOUT -> "The sync service took too long to respond."
    HubIssue.RATE -> "Too many sync requests. Try again in a moment."
    HubIssue.AUTH -> "This device needs to pair again."
    HubIssue.FORBIDDEN -> "The service refused to sync. Check this device’s permissions."
    HubIssue.PROTOCOL -> "Sync paused because the service returned an unrecognized response."
    HubIssue.INVALID -> "The sync service refused this request. Check the entry and connection."
    HubIssue.EPOCH -> "The service moved to a new sync generation. Review its data."
    HubIssue.REVIEW -> "Two versions of an entry need review before syncing."
    HubIssue.STORAGE -> "Could not save the sync results. Try again."
}
