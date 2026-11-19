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
        show("无法读取本机同步状态，请重新打开应用。")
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
            if (coordinator.pair(origin, name, code)) show("已配对。请先确认是否接收 Hub 记忆。")
        } catch (failure: HubFailure) {
            show(if (failure.issue == HubIssue.INPUT) "请输入有效的 HTTPS 地址、设备名称和一次性码。"
                else failure.issue.message() + " 请核对 Hub 设备列表，再签发新的配对码。")
        } catch (error: CancellationException) {
            show("配对已中断。请核对 Hub 设备列表，再签发新的配对码。")
            throw error
        } catch (_: Exception) {
            show("未能保存配对。请核对 Hub 设备列表，再签发新的配对码。")
        }
    }

    fun sync() = start { coordinator.run() }

    fun review(conflict: SyncConflict) = start {
        mutableState.update { it.copy(review = coordinator.review(conflict.connectionId, conflict.noteId)) }
    }

    fun resolve(decision: Decision) = start {
        coordinator.review(decision.key.connectionId, decision.key.noteId, decision)
        mutableState.update { it.copy(review = null) }
        show(if (decision.choice == Resolution.ADOPT) "已采用 Hub 版本。" else "已保存决定，等待手动同步确认。")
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
        show("已清理旧同步副本。接收已关闭，请明确启用后再手动同步。")
    }

    fun enable(id: String, enabled: Boolean) {
        if (!enabled) cancelSync()
        save { repository.enable(id, enabled) }
    }

    fun approve(approval: Approval) = save {
        repository.approve(approval)
        show("已批准，等待手动同步。")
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
                show(if (failure.issue == HubIssue.PROTOCOL) "Hub 响应不受支持，请核对 Hub 版本。"
                    else failure.issue.message())
            } catch (_: MemoryFailure) {
                mutableState.update { it.copy(review = null) }
                show("本机或 Hub 版本已变更。请刷新对比，重新确认草稿。")
            } catch (_: Exception) {
                show("无法保存同步状态，请重试。")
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
                show("记忆或连接已变更，请重新预览并确认。")
            } catch (_: Exception) {
                show("无法保存同步设置，请重试。")
            }
        }
    }

    private fun show(message: String) = mutableState.update { it.copy(message = message) }
}

internal fun HubIssue.message(): String = when (this) {
    HubIssue.INPUT -> "Hub 地址或配对信息无效。"
    HubIssue.NETWORK -> "Hub 暂不可用。"
    HubIssue.TLS -> "无法验证 Hub 的 HTTPS 证书或主机名。"
    HubIssue.TIMEOUT -> "连接 Hub 超时。"
    HubIssue.RATE -> "Hub 请求太频繁，请稍后继续。"
    HubIssue.AUTH -> "设备凭证不可用，请重新配对。"
    HubIssue.FORBIDDEN -> "Hub 拒绝当前设备的同步请求，请核对设备权限。"
    HubIssue.PROTOCOL -> "Hub 返回了无法识别的响应，已暂停同步。"
    HubIssue.INVALID -> "Hub 不接受该请求，请核对内容或连接。"
    HubIssue.EPOCH -> "Hub 的记忆库代际已改变，请核对 Hub 数据。"
    HubIssue.REVIEW -> "同步遇到不同的记忆版本，待复核。"
    HubIssue.STORAGE -> "无法保存同步结果，请重试。"
}
