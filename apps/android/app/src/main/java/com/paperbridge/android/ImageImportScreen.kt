package com.paperbridge.android

import android.content.ActivityNotFoundException
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

@Composable
internal fun ImageImportContent(
    model: ImageImportViewModel,
    state: ImageImportState,
    manualTask: ManualTask?,
    taskModel: TaskViewModel,
    showPreview: () -> Unit,
) {
    val picker = rememberLauncherForActivityResult(PickVisualMedia(), model::picked)
    val pick = { automatic: Boolean ->
        if (model.beginPicker(automatic)) {
            try {
                picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))
            } catch (_: ActivityNotFoundException) {
                model.pickerUnavailable()
            }
        }
    }
    val focus = LocalFocusManager.current
    val saving = state.phase == ImportPhase.SAVING
    BackHandler(state.phase in listOf(ImportPhase.PROCESSING, ImportPhase.ERROR, ImportPhase.REVIEW)) { model.cancel() }
    state.message?.let {
        Text(it, color = if (state.phase == ImportPhase.IDLE) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.error)
    }
    if (state.conflicts.isNotEmpty()) {
        ImportConflictReview(state.conflicts, !saving, model::resolveImport)
        TextButton(onClick = model::cancel, enabled = !saving) { Text("关闭冲突审阅") }
        return
    }
    when (state.phase) {
        ImportPhase.IDLE -> {
            Button(onClick = { pick(true) }) { Text("从本人图片提取并保存到本机") }
            TextButton(onClick = { pick(false) }) { Text("导入单张图片") }
        }
        ImportPhase.PICKER -> Text("等待系统选图…")
        ImportPhase.PROCESSING -> {
            Text("正在设备上读取并识别图片…")
            TextButton(onClick = model::cancel) { Text("取消导入") }
        }
        ImportPhase.ERROR -> {
            if (state.retryImage != null) Button(onClick = model::retry) { Text("重试识别") }
            Button(onClick = { pick(false) }) { Text("重新选图") }
            TextButton(onClick = model::cancel) { Text("返回手动录入") }
        }
        ImportPhase.REVIEW, ImportPhase.SAVING -> state.review?.let { review ->
            key(review.session) {
                Text("核对图片事实", style = MaterialTheme.typography.titleLarge)
                Text("仅保存你勾选的事实和来源摘要。原图仅用于本次预览。")
                Text("端侧识别 · ${review.elapsedMs} ms")
                val highlighted = review.highlighted?.let(review.candidates::get)
                ImagePreview(review.image, highlighted?.region)
                highlighted?.let { Text("高亮来源：${it.excerpt}") }
                for ((index, candidate) in review.candidates.withIndex()) {
                    HorizontalDivider()
                    fun edit(change: (ImageCandidate) -> ImageCandidate) {
                        model.change(review) { current ->
                            current.copy(candidates = current.candidates.mapIndexed { i, entry ->
                                if (i == index) change(entry) else entry
                            })
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Checkbox(
                            checked = candidate.selected,
                            modifier = Modifier.semantics { contentDescription = "勾选${candidate.key.label}" },
                            enabled = !saving,
                            onCheckedChange = { checked -> edit { it.copy(selected = checked) } },
                        )
                        TextButton(
                            onClick = {
                                model.change(review) { it.copy(highlighted = index) }
                                focus.clearFocus()
                                showPreview()
                            },
                            enabled = !saving,
                        ) { Text("高亮${candidate.key.label}来源") }
                    }
                    Text("识别摘录：${candidate.excerpt}")
                    if (candidate.conflict) Text("同一字段识别出不同值，请对照图片复核。", color = MaterialTheme.colorScheme.error)
                    OutlinedTextField(
                        value = candidate.value,
                        onValueChange = { value -> edit { it.copy(value = value) } },
                        label = { Text("${candidate.key.label}候选值") },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        enabled = !saving,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MemoryChoice("主体", review.subject, Subject.entries, Subject::label, !saving) { subject ->
                        model.change(review) { it.copy(subject = subject) }
                    }
                    MemoryChoice("保存范围", review.scope, ImageScope.entries, ImageScope::label, !saving) { scope ->
                        model.change(review) { it.copy(scope = scope, taskId = manualTask?.id.takeIf { scope == ImageScope.TASK }) }
                    }
                }
                if (review.scope == ImageScope.TASK && manualTask == null) {
                    Text("没有活动的手动任务。仅本次需要先明确开始一轮手动任务。")
                    TextButton(onClick = { taskModel.select(TaskPage.TASK) }, enabled = !saving) { Text("前往当前任务") }
                } else if (review.scope == ImageScope.TASK && review.taskId == null) {
                    Text("手动任务已就绪，请重新选择「仅本次」以确认使用它。")
                }
                Button(
                    onClick = {
                        focus.clearFocus()
                        model.confirm(review.session, taskModel::addManualFacts)
                    },
                    enabled = !saving && review.candidates.any { it.selected } && review.subject != null &&
                        review.scope != null && (review.scope != ImageScope.TASK || review.taskId != null),
                ) { Text(if (saving) "正在保存…" else "确认图片事实") }
                Button(onClick = { pick(false) }, enabled = !saving) { Text("重新选图") }
                TextButton(onClick = model::cancel, enabled = !saving) { Text("返回手动录入") }
            }
        }
    }
}

@Composable
private fun ImagePreview(image: ImportImage, region: ImageRegion?) {
    val bitmap = remember(image) { image.bitmap.asImageBitmap() }
    Box(Modifier.fillMaxWidth().aspectRatio(1.6f)) {
        Image(bitmap, contentDescription = "正向图片预览", modifier = Modifier.matchParentSize(), contentScale = ContentScale.Fit)
        if (region != null) {
            Canvas(Modifier.matchParentSize()) {
                val rect = previewRegion(bitmap.width, bitmap.height, size, region)
                drawRect(Color(0x44FFBC24), rect.first, rect.second)
                drawRect(Color(0xFFB05C00), rect.first, rect.second, style = Stroke(width = 2.dp.toPx()))
            }
        }
    }
}

internal fun previewRegion(width: Int, height: Int, viewport: Size, region: ImageRegion): Pair<Offset, Size> {
    val scale = minOf(viewport.width / width, viewport.height / height)
    val x = (viewport.width - width * scale) / 2 + region.left * scale
    val y = (viewport.height - height * scale) / 2 + region.top * scale
    return Offset(x, y) to Size((region.right - region.left) * scale, (region.bottom - region.top) * scale)
}
