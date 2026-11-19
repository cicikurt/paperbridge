package com.paperbridge.android

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay

@Composable
internal fun HubSettings(model: SyncViewModel) {
    val state by model.state.collectAsStateWithLifecycle()
    val hub by model.summary.collectAsStateWithLifecycle()
    val id = hub.connectionId
    var pairing by remember(id) { mutableStateOf(id == null) }
    var enable by remember(id) { mutableStateOf(false) }
    var review by remember(id) { mutableStateOf<String?>(null) }
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(hub.retryAt) {
        now = System.currentTimeMillis()
        if (hub.retryAt > now) {
            delay((hub.retryAt - now).coerceAtMost(Long.MAX_VALUE / 2))
            now = System.currentTimeMillis()
        }
    }

    Text("记忆 Hub", style = MaterialTheme.typography.titleLarge)
    state.message?.let { Text(it) }
    if (id == null) {
        Text("未配对，记忆保存在本机。")
    } else {
        Text(hub.origin)
        Text(when {
            state.busy -> "正在连接或同步…"
            hub.blocked -> "同步已停止"
            now < hub.retryAt -> "等待重试"
            !hub.enabled -> "仅配对，接收已暂停"
            hub.queued.isNotEmpty() -> "待手动同步 · " + hub.queued.size + " 条"
            hub.caughtUp -> "已追上本轮 Hub 更新"
            else -> "可以手动同步"
        })
        hub.issue?.let { Text(it.message(), color = MaterialTheme.colorScheme.error) }
        if (hub.observedEpoch != null)
            Button(onClick = model::previewEpoch, enabled = !state.busy) { Text("预览旧同步副本清理范围") }
        if (!hub.enabled && !hub.blocked) {
            Button(onClick = { enable = true }, enabled = !state.busy) { Text("启用接收") }
        }
        if (hub.enabled) {
            Button(onClick = model::sync, enabled = !state.busy && !hub.blocked && now >= hub.retryAt) {
                Text(if (hub.issue == null) "立即同步" else "继续同步")
            }
            TextButton(onClick = { model.enable(id, false) }) { Text("暂停同步") }
        }
        if (hub.conflicts.isNotEmpty()) {
            Text("待复核的同步记录")
            for ((noteId, conflict) in hub.conflicts) {
                TextButton(onClick = { review = noteId }) {
                    Text(if (conflict.reason == "INVALID") "查看无法发送的记录" else "查看待复核记录")
                }
            }
        }
        if (hub.enabled && hub.observedEpoch == null && hub.tombstones.isNotEmpty()) {
            Text("已删除的同步记忆")
            for (row in hub.tombstones) {
                TextButton(onClick = { review = row.noteId }) { Text("复核删除 · " + row.noteId) }
            }
        }
        TextButton(onClick = { pairing = !pairing }, enabled = !state.busy && hub.observedEpoch == null) {
            Text(if (pairing) "关闭配对表单" else "换连接或重新配对")
        }
    }

    if (pairing && hub.observedEpoch == null) {
        var origin by remember(id) { mutableStateOf(hub.origin) }
        var name by remember { mutableStateOf("") }
        var code by remember { mutableStateOf("") }
        OutlinedTextField(origin, { origin = it }, label = { Text("Hub HTTPS 地址") },
            modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !state.busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        OutlinedTextField(name, { name = it }, label = { Text("设备名称") },
            modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !state.busy)
        OutlinedTextField(code, { code = it }, label = { Text("一次性配对码") },
            modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !state.busy,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
        Button(onClick = {
            val input = code.trim()
            code = ""
            model.pair(origin, name, input)
        }, enabled = !state.busy && origin.isNotBlank() && name.isNotBlank() && code.isNotBlank()) {
            Text("配对")
        }
    }

    if (enable && id != null) {
        AlertDialog(onDismissRequest = { enable = false }, title = { Text("接收 Hub 的全部记忆？") },
            text = { Text("下一次手动同步会下载此 Hub 中的全部记忆。之后对已同步记忆的编辑和删除也会在手动同步时发送。本机已有记忆需要逐条预览和批准。") },
            confirmButton = { TextButton(onClick = { enable = false; model.enable(id, true) }) { Text("确认启用") } },
            dismissButton = { TextButton(onClick = { enable = false }) { Text("取消") } })
    }
    state.epochReview?.let { epoch ->
        AlertDialog(onDismissRequest = model::dismissEpoch, title = { Text("接受新代际并清理旧同步副本？") },
            text = { Text("Hub 从第 ${epoch.epoch} 代变为第 ${epoch.observed} 代。将清除本机 ${epoch.scope.size} 条关联记忆及旧同步队列。其余本机记忆保留，接收保持关闭。") },
            confirmButton = { TextButton(onClick = { model.acceptEpoch(epoch) }) { Text("接受并清理") } },
            dismissButton = { TextButton(onClick = model::dismissEpoch) { Text("取消") } })
    }
    if (hub.observedEpoch == null) review?.let { noteId ->
        val conflict = hub.conflicts[noteId] ?: hub.tombstones.firstOrNull { it.noteId == noteId }?.let {
            SyncConflict(it.connectionId, it.noteId, HubIssue.REVIEW.name, null, null, it.hubRevision, it.updatedBy)
        }
        conflict?.let { SyncConflictDetails(it, model) { review = null } }
    }
}

@Composable
internal fun MemorySyncControls(stored: StoredMemory, hub: HubSummary, model: SyncViewModel) {
    val id = stored.memory.id
    val connection = hub.connectionId ?: return
    var preview by remember(id, connection) { mutableStateOf<Approval?>(null) }
    var review by remember(id, connection) { mutableStateOf(false) }
    val conflict = hub.conflicts[id]
    when {
        conflict != null -> TextButton(onClick = { review = true }) { Text("同步待复核") }
        id in hub.queued -> Text("已保存到本机，待同步")
        id in hub.approved -> Text("已批准同步")
        else -> TextButton(onClick = { preview = Approval(connection, stored) }) { Text("预览同步内容") }
    }
    if (hub.observedEpoch == null) preview?.let { approval ->
        AlertDialog(onDismissRequest = { preview = null }, title = { Text("批准同步这条记忆？") },
            text = {
                Column(Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState())) {
                    Text("完整事实、Markdown 和来源摘要会发送到 " + hub.origin + "。之后对这条记忆的编辑和删除也会同步。")
                    MemoryPreview(approval.note.memory)
                }
            },
            confirmButton = { TextButton(onClick = { preview = null; model.approve(approval) }) { Text("批准同步") } },
            dismissButton = { TextButton(onClick = { preview = null }) { Text("取消") } })
    }
    if (hub.observedEpoch == null && review && conflict != null) SyncConflictDetails(conflict, model) { review = false }
}

@Composable
private fun SyncConflictDetails(conflict: SyncConflict, model: SyncViewModel, close: () -> Unit) {
    val state by model.state.collectAsStateWithLifecycle()
    val review = state.review?.takeIf { it.key.noteId == conflict.noteId && it.key.connectionId == conflict.connectionId }
    var draft by remember(conflict.noteId) { mutableStateOf<Map<String, String>>(emptyMap()) }
    var included by remember(conflict.noteId) { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
    var fromHub by remember(conflict.noteId) { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
    var merge by remember(conflict.noteId) { mutableStateOf(false) }
    var replacementKey by remember(conflict.noteId) { mutableStateOf(FactKey.NAME) }
    var replacementValue by remember(conflict.noteId) { mutableStateOf("") }
    var approved by remember(review?.key) { mutableStateOf(false) }
    val dismiss = { model.closeReview(); close() }
    AlertDialog(onDismissRequest = dismiss, title = { Text("同步记录待复核") }, text = {
        Column(Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState())) {
            Text(HubIssue.valueOf(conflict.reason).message())
            Text("Hub 版本 " + conflict.hubRevision)
            if (conflict.resolutionOpId != null) Text("决定已保存，等待手动同步或确认回执。")
            state.message?.let { Text(it) }
            TextButton(onClick = { model.review(conflict) }, enabled = !state.busy) { Text("刷新版本并对比") }
            if (review != null) {
                val local = review.local?.memory
                val remote = review.remote.memory
                Text("本机版本 ${review.key.localRevision}")
                when {
                    local == null -> Text("此设备无副本")
                    local.deleted -> Text("本机已删除")
                    else -> MemoryPreview(local)
                }
                Text("Hub 版本 ${review.key.hubRevision} · 最近更新设备 ${review.remote.updatedBy}")
                if (remote.deleted) Text("Hub 中已删除") else MemoryPreview(remote)
                TextButton(onClick = { model.resolve(Decision(review.key, Resolution.ADOPT)) }, enabled = !state.busy) {
                    Text(if (local?.deleted == true && !remote.deleted) "撤销本机删除并采用 Hub 版本" else "采用 Hub 版本")
                }
                if (!review.approved) {
                    Checkbox(checked = approved, onCheckedChange = { approved = it })
                    Text("批准将预览内容以及今后的编辑或删除同步到这个 Hub")
                }
                val ready = !state.busy && (review.approved || approved)
                val localFacts = local?.facts.orEmpty().associateBy { it.id }
                val remoteFacts = remote.facts.associateBy { it.id }
                val ids = localFacts.keys + remoteFacts.keys
                if (ids.isNotEmpty()) {
                    Checkbox(checked = merge, onCheckedChange = { merge = it })
                    Text("手动选择和编辑要发布的事实")
                }
                val facts = ids.mapNotNull { id ->
                    val fact = (if (fromHub[id] == true) remoteFacts[id] else localFacts[id])
                        ?: remoteFacts[id] ?: checkNotNull(localFacts[id])
                    val value = draft[id] ?: fact.value
                    if (merge) {
                        Checkbox(checked = included[id] != false, onCheckedChange = { included = included + (id to it) })
                        Text("包含 ${fact.key.label} · 来源 ${fact.source.label} · 版本 ${fact.source.revision}")
                        if (id in localFacts && id in remoteFacts) {
                            Checkbox(checked = fromHub[id] == true, onCheckedChange = { fromHub = fromHub + (id to it) })
                            Text("使用 Hub 来源")
                        }
                        OutlinedTextField(value, { draft = draft + (id to it) }, label = { Text(fact.key.label) })
                    }
                    if (included[id] == false) null else fact.copy(value = value, confirmed = value == fact.value && fact.confirmed)
                }
                if (merge) Text(MemoryContract.markdownFor(facts))
                if (remote.deleted) {
                    if (local != null && !local.deleted) TextButton(
                        onClick = { model.resolve(Decision(review.key, Resolution.RESTORE, facts.takeIf { merge }, approved)) },
                        enabled = ready,
                    ) { Text("确认在 Hub 恢复预览内容") }
                    if (local?.deleted == true) {
                        Text("重新录入并确认要恢复的内容。")
                        MemoryChoice("恢复字段", replacementKey, FactKey.entries, FactKey::label, ready) {
                            replacementKey = it
                        }
                        OutlinedTextField(replacementValue, { replacementValue = it }, label = { Text("恢复内容") })
                        TextButton(onClick = { model.resolve(Decision(review.key, Resolution.RESTORE, approve = approved,
                            replacement = replacementKey to replacementValue)) },
                            enabled = ready && replacementValue.isNotBlank() && replacementValue.length <= 2000) {
                            Text("确认在 Hub 恢复新录入内容")
                        }
                    }
                } else {
                    if (local != null && !local.deleted) TextButton(
                        onClick = { model.resolve(Decision(review.key, Resolution.PUBLISH, approve = approved)) },
                        enabled = ready,
                    ) { Text("发布本机版本") }
                    if (merge) TextButton(
                        onClick = { model.resolve(Decision(review.key, Resolution.MERGE, facts, approved)) },
                        enabled = ready,
                    ) { Text("发布已预览的合并内容") }
                    TextButton(onClick = { model.resolve(Decision(review.key, Resolution.DELETE, approve = approved)) },
                        enabled = ready) { Text("继续删除 Hub 记忆") }
                }
            }
        }
    }, confirmButton = { TextButton(onClick = dismiss) { Text("关闭") } })
}

@Composable
private fun MemoryPreview(memory: Memory) {
    for (fact in memory.facts) {
        Text(fact.key.label + " · " + fact.value)
        Text("来源 · " + fact.source.label + " · 版本 " + fact.source.revision)
    }
    Text("规范 Markdown")
    Text(memory.markdown)
}
