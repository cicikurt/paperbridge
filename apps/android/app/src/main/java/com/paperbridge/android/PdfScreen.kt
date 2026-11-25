package com.paperbridge.android

import androidx.activity.compose.BackHandler
import androidx.annotation.RequiresApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Button
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@RequiresApi(35)
@Composable
internal fun PdfContent(
    model: PdfViewModel,
    state: PdfState,
    taskModel: TaskViewModel,
    manualTask: ManualTask?,
    saveAs: () -> Unit,
    scrollToPreview: () -> Unit,
) {
    val focus = LocalFocusManager.current
    state.message?.let { Text(it) }
    when (state.phase) {
        PdfPhase.IDLE -> Unit
        PdfPhase.PICK -> Text("Waiting for a PDF…")
        PdfPhase.SAVE_AS -> Text("Waiting for a save location…")
        PdfPhase.BUSY -> {
            Text("Processing the PDF on this device…")
            TextButton(onClick = model::cancel) { Text("Cancel PDF operation") }
        }
        PdfPhase.READY -> {
            PdfHeading("PDF copy ready")
            Button(onClick = saveAs) { Text("Save a filled copy") }
            TextButton(onClick = model::cancel) { Text("Cancel PDF operation") }
        }
        PdfPhase.DONE -> {
            BackHandler(onBack = model::cancel)
            PdfHeading("Filled PDF copy saved")
            Text("Open the copy from the folder you chose to check it before using it.")
            Button(onClick = model::cancel) { Text("Done") }
            TextButton(onClick = model::resumeForm) { Text("Edit fields") }
        }
        PdfPhase.REVIEW -> {
            val review = state.review ?: return
            if (state.showMemory) {
                Button(onClick = model::resumeForm) { Text("Continue filling the PDF") }
                TextButton(onClick = model::cancel) { Text("Close PDF") }
                return
            }
            val preview = state.page
            val reviewingImport = state.mode == PdfMode.IMPORT
            val back = if (preview != null && reviewingImport) model::closePage else model::cancel
            BackHandler(onBack = back)
            val show: (Int) -> Unit = { page ->
                focus.clearFocus()
                model.showPage(page)
                scrollToPreview()
            }
            if (preview != null) {
                PdfBack(if (reviewingImport) "Back to review" else "Close preview", back)
                PdfOriginalPage(review, preview, show)
                return
            }
            PdfBack("Close PDF", back)
            if (state.conflicts.isNotEmpty()) {
                PdfHeading("Review conflicting details")
                ImportConflictReview(state.conflicts, true, model::resolveImport)
                return
            }
            key(review.input.digest) {
                when {
                    reviewingImport && review.text != null ->
                        PdfImportReview(review.input.name, review.text, state, manualTask, model, taskModel, show)
                    review.form != null ->
                        PdfFormReview(review.input.name, review.form, state, model)
                }
            }
        }
    }
}

@Composable
private fun PdfHeading(title: String) {
    Text(
        title,
        style = MaterialTheme.typography.headlineMedium,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier.semantics { heading() },
    )
}

@Composable
private fun PdfBack(label: String, onClick: () -> Unit) {
    TextButton(onClick = onClick, contentPadding = PaddingValues(horizontal = 0.dp)) {
        Text(label)
    }
}

@Composable
private fun PdfMetadata(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun PdfCard(content: @Composable ColumnScope.() -> Unit) {
    OutlinedCard(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.outlinedCardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            content = content,
        )
    }
}

@Composable
private fun PdfSelection(
    label: String,
    description: String,
    selected: Boolean,
    enabled: Boolean = true,
    emphasized: Boolean = false,
    onChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            .toggleable(value = selected, enabled = enabled, role = Role.Checkbox, onValueChange = onChange)
            .semantics { contentDescription = description },
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(selected, onCheckedChange = null, enabled = enabled)
        Text(
            label,
            style = if (emphasized) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium,
            fontWeight = if (emphasized) FontWeight.SemiBold else null,
            color = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun PdfOriginalPage(review: PdfReview, preview: PdfPagePreview, showPage: (Int) -> Unit) {
    val pageCount = review.text?.pageCount
    val bitmap = preview.bitmap
    val image = remember(bitmap) { bitmap.asImageBitmap() }
    PdfHeading("Original PDF")
    PdfMetadata(review.input.name)
    Text(
        if (pageCount == null) "Page ${preview.page}" else "Page ${preview.page} of $pageCount",
        style = MaterialTheme.typography.titleMedium,
    )
    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val height = (maxWidth / (bitmap.width.toFloat() / bitmap.height)).coerceAtMost(540.dp)
            Image(
                image,
                contentDescription = "Original PDF, page ${preview.page}",
                modifier = Modifier.fillMaxWidth().height(height),
                contentScale = ContentScale.Fit,
            )
        }
    }
    if (pageCount != null && pageCount > 1) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            TextButton(enabled = preview.page > 1, onClick = { showPage(preview.page - 1) }) { Text("Previous page") }
            TextButton(enabled = preview.page < pageCount, onClick = { showPage(preview.page + 1) }) { Text("Next page") }
        }
    }
}

@RequiresApi(35)
@Composable
private fun PdfImportReview(
    filename: String,
    text: PdfText,
    state: PdfState,
    manualTask: ManualTask?,
    model: PdfViewModel,
    taskModel: TaskViewModel,
    showPage: (Int) -> Unit,
) {
    val focus = LocalFocusManager.current
    val pages = if (text.pageCount == 1) "page" else "pages"
    PdfHeading("Review PDF details")
    PdfMetadata("$filename · ${text.pageCount} $pages")
    if (text.emptyPages.isNotEmpty()) {
        val label = if (text.emptyPages.size == 1) "page" else "pages"
        Text("No text found on $label ${text.emptyPages.joinToString(", ")}.")
    }
    if (text.candidates.isEmpty()) {
        Text("No labeled details found.")
        TextButton(onClick = { showPage(1) }) { Text("View original PDF") }
        return
    }
    for ((index, candidate) in text.candidates.withIndex()) {
        PdfCard {
            PdfSelection(candidate.key.label, "Select PDF ${candidate.key.label}", candidate.selected, emphasized = true) { selected ->
                model.changeCandidate(index) { it.copy(selected = selected) }
            }
            OutlinedTextField(
                candidate.value,
                onValueChange = { value -> model.changeCandidate(index) { it.copy(value = value) } },
                label = { Text("Value to save") },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
            )
            PdfMetadata(candidate.excerpt)
            TextButton(
                onClick = { showPage(candidate.page) },
                contentPadding = PaddingValues(horizontal = 0.dp),
            ) { Text("View page ${candidate.page} · line ${candidate.line}") }
        }
    }
    MemoryChoice("Whose information?", state.subject, Subject.entries, Subject::label, true, model::chooseSubject)
    MemoryChoice("Where to save", state.scope, ImageScope.entries, ImageScope::label, true) { model.chooseScope(it, manualTask) }
    val canUseScope = state.scope != ImageScope.TASK || (state.taskId != null && state.taskId == manualTask?.id)
    if (!canUseScope) {
        Text("Start a temporary task, then choose This task only again.")
        TextButton(onClick = { taskModel.select(TaskPage.TASK) }) { Text("Go to current task") }
    }
    Button(
        onClick = { focus.clearFocus(); model.confirm(taskModel::addManualFacts) },
        enabled = text.candidates.any { it.selected } && state.subject != null && state.scope != null && canUseScope,
        modifier = Modifier.fillMaxWidth(),
    ) { Text("Save selected details") }
}

@RequiresApi(35)
@Composable
private fun PdfFormReview(filename: String, form: PdfForm, state: PdfState, model: PdfViewModel) {
    PdfHeading("Review PDF fields")
    PdfMetadata(filename)
    form.blocked?.let { reason ->
        Text(reason, color = MaterialTheme.colorScheme.error)
        return
    }
    val focus = LocalFocusManager.current
    for (field in form.fields) {
        key(field.name) {
            PdfCard {
                Text(field.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                if (field.page != null && field.page > 1) PdfMetadata("Page ${field.page}")
                if (field.original.isNotEmpty()) PdfMetadata("Original · ${field.original}")
                val reason = field.reason
                if (reason != null) {
                    Text(reason, style = MaterialTheme.typography.bodyMedium)
                } else {
                    val edit = state.edits[field.name] ?: PdfEdit("")
                    val problem = field.error(edit.value)
                    val showError = edit.value.isNotEmpty() && problem != null
                    OutlinedTextField(
                        edit.value,
                        onValueChange = { model.edit(field, it) },
                        label = { Text("New value") },
                        supportingText = if (showError) ({ Text(checkNotNull(problem)) }) else null,
                        modifier = Modifier.fillMaxWidth().semantics { contentDescription = "New value for ${field.name}" },
                        singleLine = true,
                        isError = showError,
                    )
                    if (state.availableFacts.isNotEmpty()) {
                        MemoryChoice("Use saved info", edit.binding, state.availableFacts,
                            { "${it.fact.key.label} · ${it.fact.value}" }, true) { model.edit(field, it.fact.value, it) }
                    }
                    PdfSelection("Include in copy", "Approve ${field.name}", edit.approved, enabled = problem == null) {
                        model.approve(field, it)
                    }
                }
            }
        }
    }
    Button(
        onClick = { focus.clearFocus(); model.prepareCopy() },
        enabled = state.edits.values.any { it.approved },
        modifier = Modifier.fillMaxWidth(),
    ) { Text("Prepare a copy") }
    TextButton(onClick = model::manageMemory) { Text("Manage saved info") }
}
