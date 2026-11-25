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
    showAutomatic: Boolean = true,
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
        TextButton(onClick = model::cancel, enabled = !saving) { Text("Close review") }
        return
    }
    when (state.phase) {
        ImportPhase.IDLE -> {
            Button(onClick = { pick(false) }, modifier = Modifier.fillMaxWidth()) { Text("Choose a photo") }
            if (showAutomatic) {
                TextButton(onClick = { pick(true) }) { Text("Find and save details from a photo") }
            }
        }
        ImportPhase.PICKER -> Text("Waiting for a photo…")
        ImportPhase.PROCESSING -> {
            Text("Reading the photo on this device…")
            TextButton(onClick = model::cancel) { Text("Cancel import") }
        }
        ImportPhase.ERROR -> {
            if (state.retryImage != null) Button(onClick = model::retry) { Text("Try again") }
            Button(onClick = { pick(false) }) { Text("Choose another photo") }
            TextButton(onClick = model::cancel) { Text("Back to add information") }
        }
        ImportPhase.REVIEW, ImportPhase.SAVING -> state.review?.let { review ->
            key(review.session) {
                Text("Review photo details", style = MaterialTheme.typography.titleLarge)
                Text("Choose what to save. The original photo stays where it is.")
                val highlighted = review.highlighted?.let(review.candidates::get)
                ImagePreview(review.image, highlighted?.region)
                highlighted?.let { Text("Highlighted source · ${it.excerpt}") }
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
                            modifier = Modifier.semantics { contentDescription = "Select ${candidate.key.label}" },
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
                        ) { Text("Show source for ${candidate.key.label}") }
                    }
                    Text("From the photo · ${candidate.excerpt}")
                    if (candidate.conflict) Text("The photo contains different values for this field. Check which one is correct.", color = MaterialTheme.colorScheme.error)
                    OutlinedTextField(
                        value = candidate.value,
                        onValueChange = { value -> edit { it.copy(value = value) } },
                        label = { Text("Suggested ${candidate.key.label}") },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        enabled = !saving,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MemoryChoice("Whose information?", review.subject, Subject.entries, Subject::label, !saving) { subject ->
                        model.change(review) { it.copy(subject = subject) }
                    }
                    MemoryChoice("Where to save", review.scope, ImageScope.entries, ImageScope::label, !saving) { scope ->
                        model.change(review) { it.copy(scope = scope, taskId = manualTask?.id.takeIf { scope == ImageScope.TASK }) }
                    }
                }
                if (review.scope == ImageScope.TASK && manualTask == null) {
                    Text("Start a temporary task to use these details for one task only.")
                    TextButton(onClick = { taskModel.select(TaskPage.TASK) }, enabled = !saving) { Text("Go to Start") }
                } else if (review.scope == ImageScope.TASK && review.taskId == null) {
                    Text("Choose This task only again to link these details to the new task.")
                }
                Button(
                    onClick = {
                        focus.clearFocus()
                        model.confirm(review.session, taskModel::addManualFacts)
                    },
                    enabled = !saving && review.candidates.any { it.selected } && review.subject != null &&
                        review.scope != null && (review.scope != ImageScope.TASK || review.taskId != null),
                ) { Text(if (saving) "Saving…" else "Save selected details") }
                TextButton(onClick = { pick(false) }, enabled = !saving) { Text("Choose another photo") }
                TextButton(onClick = model::cancel, enabled = !saving) { Text("Back to add information") }
            }
        }
    }
}

@Composable
private fun ImagePreview(image: ImportImage, region: ImageRegion?) {
    val bitmap = remember(image) { image.bitmap.asImageBitmap() }
    Box(Modifier.fillMaxWidth().aspectRatio(1.6f)) {
        Image(bitmap, contentDescription = "Photo preview", modifier = Modifier.matchParentSize(), contentScale = ContentScale.Fit)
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
