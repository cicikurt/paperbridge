package com.paperbridge.android

import androidx.activity.compose.BackHandler
import androidx.annotation.RequiresApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

@RequiresApi(35)
@Composable
internal fun PdfContent(
    model: PdfViewModel,
    state: PdfState,
    taskModel: TaskViewModel,
    manualTask: ManualTask?,
    pick: (PdfMode, PdfLocation?) -> Unit,
    saveAs: () -> Unit,
    imageFacts: List<Fact>,
    scrollToPreview: () -> Unit,
) {
    val focus = LocalFocusManager.current
    state.message?.let { Text(it) }
    when (state.phase) {
        PdfPhase.IDLE -> {
            ImportedFacts("本次图片导入已保存", imageFacts)
            ImportedFacts("本次 PDF 导入已保存", state.savedFacts) { pick(PdfMode.SOURCE, it) }
            Button(onClick = { pick(PdfMode.FILL, null) }) { Text("填写 PDF 副本") }
            Button(onClick = { pick(PdfMode.AUTO_IMPORT, null) }) { Text("从本人 PDF 提取并保存到本机") }
            TextButton(onClick = { pick(PdfMode.IMPORT, null) }) { Text("导入 PDF 文字") }
        }
        PdfPhase.PICK -> Text("等待系统选择 PDF…")
        PdfPhase.SAVE_AS -> Text("等待选择副本保存位置…")
        PdfPhase.BUSY -> {
            Text("正在设备上处理 PDF…")
            TextButton(onClick = model::cancel) { Text("取消 PDF 操作") }
        }
        PdfPhase.READY -> {
            Text("私有副本已核对。请选择新的保存位置。")
            Button(onClick = saveAs) { Text("选择副本保存位置") }
            TextButton(onClick = model::cancel) { Text("取消 PDF 操作") }
        }
        PdfPhase.REVIEW -> {
            val review = state.review ?: return
            if (state.showMemory) {
                Button(onClick = model::resumeForm) { Text("继续填写 PDF") }
                TextButton(onClick = model::cancel) { Text("关闭 PDF") }
                return
            }
            BackHandler(onBack = model::cancel)
            if (state.conflicts.isNotEmpty()) {
                ImportConflictReview(state.conflicts, true, model::resolveImport)
                TextButton(onClick = model::cancel) { Text("关闭冲突审阅") }
                return
            }
            key(review.input.digest) {
                Text(review.input.name, style = MaterialTheme.typography.titleLarge)
                Text("SHA-256 ${review.input.digest}")
                state.page?.let { preview ->
                    val image = remember(preview) { preview.bitmap.asImageBitmap() }
                    Text("原件预览 · 第 ${preview.page} 页")
                    Image(image, contentDescription = "PDF 原件第 ${preview.page} 页",
                        modifier = Modifier.fillMaxWidth().heightIn(max = 440.dp), contentScale = ContentScale.Fit)
                }
                val show: (Int) -> Unit = { page ->
                    focus.clearFocus()
                    model.showPage(page)
                    scrollToPreview()
                }
                if (state.mode == PdfMode.IMPORT && review.text != null) {
                    PdfImportReview(review, state, manualTask, model, taskModel, show)
                }
                review.form?.let { form -> PdfFormReview(form, state, model) }
                val location = state.location ?: state.page?.let { PdfLocation(review.input.digest, it.page) }
                if (location != null) {
                    TextButton(onClick = { pick(PdfMode.SOURCE, location) }) { Text("重选并核对同一原件") }
                }
                TextButton(onClick = model::cancel) { Text("关闭 PDF") }
            }
        }
    }
}

@RequiresApi(35)
@Composable
private fun PdfImportReview(
    review: PdfReview,
    state: PdfState,
    manualTask: ManualTask?,
    model: PdfViewModel,
    taskModel: TaskViewModel,
    showPage: (Int) -> Unit,
) {
    val text = requireNotNull(review.text)
    val focus = LocalFocusManager.current
    Text("核对 PDF 事实 · 共 ${text.pageCount} 页", style = MaterialTheme.typography.titleMedium)
    Text("请对照原件核对提取行。扫描页可改用图片识别或手动录入。")
    if (text.emptyPages.isNotEmpty()) {
        Text("第 ${text.emptyPages.joinToString("、")} 页没有可提取文字，可能为空白或扫描页。")
    }
    MemoryChoice("查看原件页", state.page?.page, (1..text.pageCount).toList(), { "第 $it 页" }, true, showPage)
    if (text.candidates.isEmpty()) {
        Text("未发现支持的「标签：值」事实。")
        return
    }
    for ((index, candidate) in text.candidates.withIndex()) {
        HorizontalDivider()
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Checkbox(candidate.selected, onCheckedChange = { selected -> model.changeCandidate(index) { it.copy(selected = selected) } },
                modifier = Modifier.semantics { contentDescription = "勾选 PDF ${candidate.key.label}" })
            TextButton(onClick = { showPage(candidate.page) }) { Text("定位第 ${candidate.page} 页") }
        }
        Text("第 ${candidate.page} 页 · 提取第 ${candidate.line} 行 · ${candidate.excerpt}")
        if (candidate.original != candidate.value.trim()) Text("值经修正")
        OutlinedTextField(candidate.value, onValueChange = { value -> model.changeCandidate(index) { it.copy(value = value) } },
            label = { Text("PDF ${candidate.key.label}候选值") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        MemoryChoice("主体", state.subject, Subject.entries, Subject::label, true, model::chooseSubject)
        MemoryChoice("保存范围", state.scope, ImageScope.entries, ImageScope::label, true) { model.chooseScope(it, manualTask) }
    }
    if (state.scope == ImageScope.TASK && (state.taskId == null || manualTask?.id != state.taskId)) {
        Text("仅本次需要活动的手动任务。请开始任务后重新选择保存范围。")
        TextButton(onClick = { taskModel.select(TaskPage.TASK) }) { Text("前往当前任务") }
    }
    Button(onClick = {
        focus.clearFocus()
        model.confirm(taskModel::addManualFacts)
    }, enabled = text.candidates.any { it.selected } && state.subject != null && state.scope != null &&
        (state.scope != ImageScope.TASK || state.taskId != null)) { Text("确认 PDF 事实") }
}

@RequiresApi(35)
@Composable
private fun PdfFormReview(form: PdfForm, state: PdfState, model: PdfViewModel) {
    Text("逐字段填写 PDF 副本", style = MaterialTheme.typography.titleMedium)
    form.blocked?.let { reason ->
        Text(reason, color = MaterialTheme.colorScheme.error)
        return
    }
    Text("支持普通单行文本及可见 ASCII 字符。批准后生成单独的副本。")
    if (state.availableFacts.isEmpty()) Text("没有适用于当前填写的已确认资料。你仍可手动输入。")
    val focus = LocalFocusManager.current
    for (field in form.fields) {
        key(field.name) {
            HorizontalDivider()
            Text(if (field.page == null) field.name else "${field.name} · 第 ${field.page} 页")
            Text("原值 · ${field.original.ifEmpty { "空" }}")
            val reason = field.reason
            if (reason != null) {
                Text(reason)
            } else {
                val edit = state.edits[field.name] ?: PdfEdit("")
                val problem = field.error(edit.value)
                OutlinedTextField(edit.value, onValueChange = { model.edit(field, it) },
                    label = { Text("${field.name} 新值") }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                    isError = edit.value.isNotEmpty() && problem != null)
                if (edit.value.isNotEmpty() && problem != null) Text(problem, color = MaterialTheme.colorScheme.error)
                if (state.availableFacts.isNotEmpty()) {
                    MemoryChoice("${field.name} 使用已确认资料", edit.binding, state.availableFacts,
                        { "${it.fact.key.label} · ${it.fact.value}" }, true) { model.edit(field, it.fact.value, it) }
                }
                Row {
                    Checkbox(edit.approved, onCheckedChange = { model.approve(field, it) }, enabled = problem == null,
                        modifier = Modifier.semantics { contentDescription = "批准 ${field.name}" })
                    Text("批准填写 ${field.name}")
                }
            }
        }
    }
    TextButton(onClick = model::manageMemory) { Text("管理本机记忆") }
    Button(onClick = { focus.clearFocus(); model.prepareCopy() },
        enabled = state.edits.values.any { it.approved }) { Text("准备填写副本") }
}
