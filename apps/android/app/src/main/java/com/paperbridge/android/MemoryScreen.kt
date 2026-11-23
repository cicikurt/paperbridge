package com.paperbridge.android

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle

@Composable
internal fun ImportedFacts(
    title: String,
    facts: List<Fact>,
    verifyPdfSource: ((PdfLocation) -> Unit)? = null,
) {
    if (facts.isEmpty()) return
    var selected by remember(facts) { mutableStateOf<Source?>(null) }
    Text(title, style = MaterialTheme.typography.titleMedium)
    for (fact in facts) {
        TextButton(onClick = { selected = fact.source }) {
            Text("${fact.key.label} · ${fact.value} · 查看来源")
        }
    }
    selected?.let { source -> SourceDetails(source, null, verifyPdfSource) { selected = null } }
}

@Composable
internal fun MemoryContent(
    model: MemoryViewModel,
    manualTask: ManualTask?,
    addManualFact: (String, Fact) -> Boolean,
    endManualTask: () -> Unit,
    syncModel: SyncViewModel? = null,
    verifyPdfSource: ((PdfLocation) -> Unit)? = null,
) {
    val state by model.state.collectAsStateWithLifecycle()
    val hub = syncModel?.summary?.collectAsStateWithLifecycle()?.value
    val sync = syncModel?.state?.collectAsStateWithLifecycle()?.value
    val focus = LocalFocusManager.current
    var details by remember { mutableStateOf<MemoryEntry?>(null) }
    var deletion by remember { mutableStateOf<MemoryEntry?>(null) }
    var clearing by remember { mutableStateOf(false) }
    val isolated = hub?.takeIf { it.observedEpoch != null }?.approved.orEmpty()
    LaunchedEffect(isolated) {
        if (state.editor?.original?.note?.memory?.id in isolated) model.closeEditor()
        if (details?.note?.memory?.id in isolated) details = null
        if (deletion?.note?.memory?.id in isolated) deletion = null
    }

    Text("本机记忆", style = MaterialTheme.typography.titleLarge)
    state.message?.let { Text(it) }
    sync?.message?.let { Text(it) }
    state.error?.let { error ->
        Text(
            when (error) {
                ErrorCode.CONFLICT -> "版本已变更，请重新加载并核对。"
                ErrorCode.STALE -> "该记忆或手动任务已不存在。"
                ErrorCode.INVALID_INPUT -> "请输入有效的事实值（最多 2000 个字符）。"
                else -> "读取或写入本机记忆失败，请重试。"
            },
            color = MaterialTheme.colorScheme.error,
        )
        if (error == ErrorCode.CONFLICT && state.editor?.original != null) {
            TextButton(onClick = model::reload, enabled = !state.busy) { Text("重新加载已保存版本") }
        }
    }

    val editor = state.editor
    if (editor == null) {
        Button(onClick = { model.edit() }, enabled = !state.busy) { Text("添加事实") }
    } else {
        Text(if (editor.original == null) "确认新事实" else "编辑已保存事实")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MemoryChoice("事实键", editor.key, FactKey.entries, FactKey::label, !state.busy) {
                model.changeEditor(editor.copy(key = it))
            }
            MemoryChoice("主体", editor.subject, Subject.entries, Subject::label, !state.busy) {
                model.changeEditor(editor.copy(subject = it))
            }
        }
        OutlinedTextField(
            value = editor.value, onValueChange = { model.changeEditor(editor.copy(value = it)) },
            label = { Text("事实值") }, modifier = Modifier.fillMaxWidth(), enabled = !state.busy,
        )
        Button(
            onClick = {
                focus.clearFocus()
                model.save()
            },
            enabled = !state.busy && state.error != ErrorCode.CONFLICT,
        ) { Text("确认保存到本机") }
        if (editor.original == null && manualTask != null) {
            Button(
                onClick = {
                    focus.clearFocus()
                    model.saveForTask(manualTask.id, addManualFact)
                },
                enabled = !state.busy,
            ) { Text("仅本次") }
        }
        TextButton(onClick = model::closeEditor, enabled = !state.busy) { Text("关闭编辑") }
    }

    OutlinedTextField(
        value = state.query, onValueChange = model::search,
        label = { Text("搜索事实键、值或来源") }, modifier = Modifier.fillMaxWidth(),
    )
    val query = state.query.trim()
    val matches = state.entries.filter { entry ->
        if (entry.note.memory.id in isolated) return@filter false
        with(entry.fact) {
            listOf(key.name, key.label, value, source.label, entry.sourceDevice().orEmpty())
                .any { it.contains(query, ignoreCase = true) }
        }
    }
    if (matches.isEmpty()) Text(if (query.isEmpty()) "暂无本机记忆" else "未找到匹配事实")
    val displayedNotes = mutableSetOf<String>()
    for (entry in matches) {
        HorizontalDivider()
        Text("${entry.fact.key.label} · ${entry.fact.value}")
        if (entry.needsReview) Text("需复核", color = MaterialTheme.colorScheme.error)
        Row {
            TextButton(onClick = { details = entry }) { Text("来源详情") }
            TextButton(onClick = { model.edit(entry) }, enabled = !state.busy && editor == null) { Text("编辑") }
            TextButton(onClick = { deletion = entry }, enabled = !state.busy && editor == null) { Text("删除") }
        }
        if (hub != null && displayedNotes.add(entry.note.memory.id)) {
            MemorySyncControls(entry.note, hub, syncModel)
        }
    }
    TextButton(onClick = { clearing = true }, enabled = !state.busy) { Text("清空本机记忆") }

    details?.let { entry ->
        SourceDetails(entry.fact.source, entry.sourceDevice(), verifyPdfSource) { details = null }
    }
    deletion?.let { entry ->
        MemoryConfirmation("删除这条事实？", { deletion = null }) {
            deletion = null
            model.delete(entry)
        }
    }
    if (clearing) {
        MemoryConfirmation("清空本机记忆和当前任务资料？", { clearing = false }) {
            clearing = false
            model.erase(endManualTask)
        }
    }
}

private fun MemoryEntry.sourceDevice(): String? {
    val id = fact.source.id
    return if (id in note.sourceDevices) {
        note.sourceDevices[id]?.takeIf(String::isNotBlank) ?: "来源设备未知"
    } else {
        null
    }
}

@Composable
internal fun SourceDetails(
    source: Source, device: String?, verifyPdfSource: ((PdfLocation) -> Unit)? = null, dismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text("事实来源") },
        text = {
            Column {
                Text(source.label)
                Text("来源版本 ${source.revision}")
                device?.let { Text(it) }
                if (!source.available) Text("来源不可用")
                if (source.id.startsWith("image:")) Text("原图仅用于导入时预览。")
                val location = source.pdfLocation()
                if (location != null && verifyPdfSource != null) {
                    Text("重新选择原 PDF 可核对 SHA-256 并定位来源页。")
                    TextButton(onClick = { dismiss(); verifyPdfSource(location) }) { Text("重选 PDF 原件") }
                }
            }
        },
        confirmButton = { TextButton(onClick = dismiss) { Text("关闭") } },
    )
}

@Composable
internal fun <T> MemoryChoice(
    label: String, selected: T?, options: List<T>, text: (T) -> String, enabled: Boolean, select: (T) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Column {
        TextButton(onClick = { expanded = true }, enabled = enabled) { Text("$label · ${selected?.let(text) ?: "请选择"}") }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            for (item in options) {
                DropdownMenuItem(text = { Text(text(item)) }, onClick = {
                    select(item)
                    expanded = false
                })
            }
        }
    }
}

@Composable
private fun MemoryConfirmation(title: String, dismiss: () -> Unit, confirm: () -> Unit) {
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(title) },
        dismissButton = { TextButton(onClick = dismiss) { Text("取消") } },
        confirmButton = { TextButton(onClick = confirm) { Text("确认") } },
    )
}
