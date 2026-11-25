package com.paperbridge.android

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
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
            Text("${fact.key.label} · ${fact.value} · View source")
        }
    }
    selected?.let { source -> SourceDetails(source, null, verifyPdfSource) { selected = null } }
}

@Composable
internal fun SavedInfoHeader(
    showDraft: Boolean,
    toggleDraft: () -> Unit,
    canDelete: Boolean,
    deleteAll: () -> Unit,
) {
    var clearing by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            stringResource(R.string.saved_info),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.weight(1f),
        )
        MemoryActionsMenu("Saved info options") { close ->
            DropdownMenuItem(
                text = { Text(if (showDraft) "Hide draft" else "Draft") },
                onClick = { close(); toggleDraft() },
            )
            DropdownMenuItem(
                text = { Text("Delete device data", color = MaterialTheme.colorScheme.error) },
                enabled = canDelete,
                onClick = { close(); clearing = true },
            )
        }
    }
    if (clearing) {
        MemoryConfirmation("Delete saved information and the current task?", { clearing = false }) {
            clearing = false
            deleteAll()
        }
    }
}

@Composable
private fun MemoryActionsMenu(description: String, items: @Composable (close: () -> Unit) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        IconButton(
            onClick = { expanded = true },
            modifier = Modifier.semantics { contentDescription = description },
        ) {
            Text("⋮", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.clearAndSetSemantics {})
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            items { expanded = false }
        }
    }
}

@Composable
internal fun MemoryContent(
    model: MemoryViewModel,
    manualTask: ManualTask?,
    addManualFact: (String, Fact) -> Boolean,
    syncModel: SyncViewModel? = null,
    verifyPdfSource: ((PdfLocation) -> Unit)? = null,
) {
    val state by model.state.collectAsStateWithLifecycle()
    val hub = syncModel?.summary?.collectAsStateWithLifecycle()?.value
    val sync = syncModel?.state?.collectAsStateWithLifecycle()?.value
    val focus = LocalFocusManager.current
    var details by remember { mutableStateOf<MemoryEntry?>(null) }
    var deletion by remember { mutableStateOf<MemoryEntry?>(null) }
    val isolated = hub?.takeIf { it.observedEpoch != null }?.approved.orEmpty()
    LaunchedEffect(isolated) {
        if (state.editor?.original?.note?.memory?.id in isolated) model.closeEditor()
        if (details?.note?.memory?.id in isolated) details = null
        if (deletion?.note?.memory?.id in isolated) deletion = null
    }

    state.message?.let { Text(it) }
    sync?.message?.let { Text(it) }
    state.error?.let { error ->
        Text(
            when (error) {
                ErrorCode.CONFLICT -> "This entry changed. Reload it and check again."
                ErrorCode.STALE -> "This entry or task is no longer available."
                ErrorCode.INVALID_INPUT -> "Enter a value of up to 2,000 characters."
                else -> "Could not open or save this information. Try again."
            },
            color = MaterialTheme.colorScheme.error,
        )
        if (error == ErrorCode.CONFLICT && state.editor?.original != null) {
            TextButton(onClick = model::reload, enabled = !state.busy) { Text("Reload saved version") }
        }
    }

    val editor = state.editor
    if (editor != null) {
        BackHandler(enabled = !state.busy, onBack = model::closeEditor)
        Text(if (editor.original == null) "Add an entry" else "Edit saved entry",
            style = MaterialTheme.typography.headlineMedium)
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            MemoryChoice("Information type", editor.key, FactKey.entries, FactKey::label, !state.busy) {
                model.changeEditor(editor.copy(key = it))
            }
            MemoryChoice("Whose information?", editor.subject, Subject.entries, Subject::label, !state.busy) {
                model.changeEditor(editor.copy(subject = it))
            }
        }
        OutlinedTextField(
            value = editor.value, onValueChange = { model.changeEditor(editor.copy(value = it)) },
            label = { Text("Value") }, modifier = Modifier.fillMaxWidth(), enabled = !state.busy,
        )
        Button(
            onClick = {
                focus.clearFocus()
                model.save()
            },
            enabled = !state.busy && state.error != ErrorCode.CONFLICT,
        ) { Text("Save on this device") }
        if (editor.original == null && manualTask != null) {
            Button(
                onClick = {
                    focus.clearFocus()
                    model.saveForTask(manualTask.id, addManualFact)
                },
                enabled = !state.busy,
            ) { Text("This task only") }
        }
        TextButton(onClick = model::closeEditor, enabled = !state.busy) { Text("Close editor") }
        return
    }

    OutlinedTextField(
        value = state.query, onValueChange = model::search,
        label = { Text("Search saved info") }, modifier = Modifier.fillMaxWidth(),
    )
    val query = state.query.trim()
    val matches = state.entries.filter { entry ->
        if (entry.note.memory.id in isolated) return@filter false
        with(entry.fact) {
            listOf(key.name, key.label, value, source.label, entry.sourceDevice().orEmpty())
                .any { it.contains(query, ignoreCase = true) }
        }
    }
    if (matches.isEmpty()) Text(if (query.isEmpty()) "Nothing saved yet." else "No matching information.")
    val displayedNotes = mutableSetOf<String>()
    for (entry in matches) {
        key(entry.note.memory.id, entry.fact.id) {
            HorizontalDivider()
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(entry.fact.key.label, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text(entry.fact.value, style = MaterialTheme.typography.bodyLarge)
                    if (entry.needsReview) Text("Needs review", color = MaterialTheme.colorScheme.error)
                }
                MemoryActionsMenu("More options for ${entry.fact.key.label}") { close ->
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.view_source)) },
                        onClick = { close(); details = entry },
                    )
                    DropdownMenuItem(
                        text = { Text("Edit") },
                        enabled = !state.busy,
                        onClick = { close(); model.edit(entry) },
                    )
                    DropdownMenuItem(
                        text = { Text("Delete", color = MaterialTheme.colorScheme.error) },
                        enabled = !state.busy,
                        onClick = { close(); deletion = entry },
                    )
                }
            }
            if (hub != null && displayedNotes.add(entry.note.memory.id)) {
                MemorySyncControls(entry.note, hub, syncModel)
            }
        }
    }

    details?.let { entry ->
        SourceDetails(entry.fact.source, entry.sourceDevice(), verifyPdfSource) { details = null }
    }
    deletion?.let { entry ->
        MemoryConfirmation("Delete this entry?", { deletion = null }) {
            deletion = null
            model.delete(entry)
        }
    }
}

private fun MemoryEntry.sourceDevice(): String? {
    val id = fact.source.id
    return if (id in note.sourceDevices) {
        note.sourceDevices[id]?.takeIf(String::isNotBlank) ?: "Unknown source device"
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
        title = { Text("Information source") },
        text = {
            Column {
                Text(source.label)
                Text("Source version ${source.revision}")
                device?.let { Text(it) }
                if (!source.available) Text("Source unavailable")
                if (source.id.startsWith("image:")) Text("The original photo can be viewed during import.")
                val location = source.pdfLocation()
                if (location != null && verifyPdfSource != null) {
                    Text("Choose the original PDF again to verify the file and open the source page.")
                    TextButton(onClick = { dismiss(); verifyPdfSource(location) }) { Text("Choose the original PDF") }
                }
            }
        },
        confirmButton = { TextButton(onClick = dismiss) { Text("Close") } },
    )
}

@Composable
internal fun <T> MemoryChoice(
    label: String, selected: T?, options: List<T>, text: (T) -> String, enabled: Boolean, select: (T) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Column {
        TextButton(onClick = { expanded = true }, enabled = enabled) { Text("$label · ${selected?.let(text) ?: "Choose…"}") }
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
        dismissButton = { TextButton(onClick = dismiss) { Text("Cancel") } },
        confirmButton = { TextButton(onClick = confirm) { Text("Confirm") } },
    )
}
