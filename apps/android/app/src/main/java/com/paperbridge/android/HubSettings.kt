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
import androidx.compose.ui.res.stringResource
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
    var pairing by remember(id) { mutableStateOf(false) }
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

    Text(stringResource(R.string.device_sync), style = MaterialTheme.typography.headlineMedium)
    state.message?.let { Text(it) }
    if (id == null) {
        Text("Connect to sync the information you approve. Original files stay on the device that imported them.")
        if (pairing) {
            TextButton(onClick = { pairing = false }) { Text("Close connection form") }
        } else {
            Button(onClick = { pairing = true }) { Text("Connect a sync service") }
        }
    } else {
        Text(hub.origin)
        Text(when {
            state.busy -> "Connecting or syncing…"
            hub.blocked -> "Sync stopped"
            now < hub.retryAt -> "Waiting to retry"
            !hub.enabled -> "Paired · Receiving paused"
            hub.queued.isNotEmpty() -> "Ready to sync · " + hub.queued.size + " pending"
            hub.caughtUp -> "Up to date"
            else -> "Ready to sync"
        })
        hub.issue?.let { Text(it.message(), color = MaterialTheme.colorScheme.error) }
        if (hub.observedEpoch != null)
            Button(onClick = model::previewEpoch, enabled = !state.busy) { Text("Review old synced copies") }
        if (!hub.enabled && !hub.blocked) {
            Button(onClick = { enable = true }, enabled = !state.busy) { Text("Enable receiving") }
        }
        if (hub.enabled) {
            Button(onClick = model::sync, enabled = !state.busy && !hub.blocked && now >= hub.retryAt) {
                Text(if (hub.issue == null) "Sync now" else "Resume sync")
            }
            TextButton(onClick = { model.enable(id, false) }) { Text("Pause sync") }
        }
        if (hub.conflicts.isNotEmpty()) {
            Text("Synced entries to review")
            for ((noteId, conflict) in hub.conflicts) {
                TextButton(onClick = { review = noteId }) {
                    Text(if (conflict.reason == "INVALID") "Review an entry that could not sync" else "Review synced entry")
                }
            }
        }
        if (hub.enabled && hub.observedEpoch == null && hub.tombstones.isNotEmpty()) {
            Text("Deleted synced entries")
            for (row in hub.tombstones) {
                TextButton(onClick = { review = row.noteId }) { Text("Review deletion · " + row.noteId) }
            }
        }
        TextButton(onClick = { pairing = !pairing }, enabled = !state.busy && hub.observedEpoch == null) {
            Text(if (pairing) "Close pairing form" else "Change connection or pair again")
        }
    }

    if (pairing && hub.observedEpoch == null) {
        var origin by remember(id) { mutableStateOf(hub.origin) }
        var name by remember { mutableStateOf("") }
        var code by remember { mutableStateOf("") }
        OutlinedTextField(origin, { origin = it }, label = { Text("Sync service HTTPS address") },
            modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !state.busy,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        OutlinedTextField(name, { name = it }, label = { Text("Device name") },
            modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !state.busy)
        OutlinedTextField(code, { code = it }, label = { Text("One-time pairing code") },
            modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !state.busy,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
        Button(onClick = {
            val input = code.trim()
            code = ""
            model.pair(origin, name, input)
        }, enabled = !state.busy && origin.isNotBlank() && name.isNotBlank() && code.isNotBlank()) {
            Text("Pair")
        }
    }

    if (enable && id != null) {
        AlertDialog(onDismissRequest = { enable = false }, title = { Text("Receive all information from this sync service?") },
            text = { Text("The next sync downloads everything from this service. Later syncs also send edits and deletions for synced entries. Review and approve each entry already on this device before sharing it.") },
            confirmButton = { TextButton(onClick = { enable = false; model.enable(id, true) }) { Text("Confirm receiving") } },
            dismissButton = { TextButton(onClick = { enable = false }) { Text("Cancel") } })
    }
    state.epochReview?.let { epoch ->
        AlertDialog(onDismissRequest = model::dismissEpoch, title = { Text("Use the new sync version and remove old synced copies?") },
            text = { Text("The sync service moved from generation ${epoch.epoch} to ${epoch.observed}. This removes ${epoch.scope.size} linked entries and the old sync queue from this device. Other saved information stays on this device. Receiving stays paused.") },
            confirmButton = { TextButton(onClick = { model.acceptEpoch(epoch) }) { Text("Accept and remove old copies") } },
            dismissButton = { TextButton(onClick = model::dismissEpoch) { Text("Cancel") } })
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
        conflict != null -> TextButton(onClick = { review = true }) { Text("Review sync") }
        id in hub.queued -> Text("Saved on this device · Sync pending")
        id in hub.approved -> Text("Approved for sync")
        else -> TextButton(onClick = { preview = Approval(connection, stored) }) { Text("Preview what will sync") }
    }
    if (hub.observedEpoch == null) preview?.let { approval ->
        AlertDialog(onDismissRequest = { preview = null }, title = { Text("Sync this entry?") },
            text = {
                Column(Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState())) {
                    Text("This sends the entry, its Markdown, and source details to " + hub.origin + ". Future edits and deletions will also sync.")
                    MemoryPreview(approval.note.memory)
                }
            },
            confirmButton = { TextButton(onClick = { preview = null; model.approve(approval) }) { Text("Approve sync") } },
            dismissButton = { TextButton(onClick = { preview = null }) { Text("Cancel") } })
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
    AlertDialog(onDismissRequest = dismiss, title = { Text("Review synced entry") }, text = {
        Column(Modifier.heightIn(max = 380.dp).verticalScroll(rememberScrollState())) {
            Text(HubIssue.valueOf(conflict.reason).message())
            Text("Service version " + conflict.hubRevision)
            if (conflict.resolutionOpId != null) Text("Your choice is saved. Sync or wait for confirmation.")
            state.message?.let { Text(it) }
            TextButton(onClick = { model.review(conflict) }, enabled = !state.busy) { Text("Refresh and compare") }
            if (review != null) {
                val local = review.local?.memory
                val remote = review.remote.memory
                Text("Version on this device ${review.key.localRevision}")
                when {
                    local == null -> Text("No copy on this device")
                    local.deleted -> Text("Deleted on this device")
                    else -> MemoryPreview(local)
                }
                Text("Service version ${review.key.hubRevision} · Last updated by ${review.remote.updatedBy}")
                if (remote.deleted) Text("Deleted on the service") else MemoryPreview(remote)
                TextButton(onClick = { model.resolve(Decision(review.key, Resolution.ADOPT)) }, enabled = !state.busy) {
                    Text(if (local?.deleted == true && !remote.deleted) "Restore from the service" else "Use the service version")
                }
                if (!review.approved) {
                    Checkbox(checked = approved, onCheckedChange = { approved = it })
                    Text("Sync what’s shown here and any future edits or deletions.")
                }
                val ready = !state.busy && (review.approved || approved)
                val localFacts = local?.facts.orEmpty().associateBy { it.id }
                val remoteFacts = remote.facts.associateBy { it.id }
                val ids = localFacts.keys + remoteFacts.keys
                if (ids.isNotEmpty()) {
                    Checkbox(checked = merge, onCheckedChange = { merge = it })
                    Text("Choose and edit what to share")
                }
                val facts = ids.mapNotNull { id ->
                    val fact = (if (fromHub[id] == true) remoteFacts[id] else localFacts[id])
                        ?: remoteFacts[id] ?: checkNotNull(localFacts[id])
                    val value = draft[id] ?: fact.value
                    if (merge) {
                        Checkbox(checked = included[id] != false, onCheckedChange = { included = included + (id to it) })
                        Text("Include ${fact.key.label} · Source ${fact.source.label} · Version ${fact.source.revision}")
                        if (id in localFacts && id in remoteFacts) {
                            Checkbox(checked = fromHub[id] == true, onCheckedChange = { fromHub = fromHub + (id to it) })
                            Text("Use the service source")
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
                    ) { Text("Restore the previewed entry on the service") }
                    if (local?.deleted == true) {
                        Text("Enter and confirm the information to restore.")
                        MemoryChoice("Information type", replacementKey, FactKey.entries, FactKey::label, ready) {
                            replacementKey = it
                        }
                        OutlinedTextField(replacementValue, { replacementValue = it }, label = { Text("Value to restore") })
                        TextButton(onClick = { model.resolve(Decision(review.key, Resolution.RESTORE, approve = approved,
                            replacement = replacementKey to replacementValue)) },
                            enabled = ready && replacementValue.isNotBlank() && replacementValue.length <= 2000) {
                            Text("Restore the new entry on the service")
                        }
                    }
                } else {
                    if (local != null && !local.deleted) TextButton(
                        onClick = { model.resolve(Decision(review.key, Resolution.PUBLISH, approve = approved)) },
                        enabled = ready,
                    ) { Text("Use this device’s version") }
                    if (merge) TextButton(
                        onClick = { model.resolve(Decision(review.key, Resolution.MERGE, facts, approved)) },
                        enabled = ready,
                    ) { Text("Share the merged entry") }
                    TextButton(onClick = { model.resolve(Decision(review.key, Resolution.DELETE, approve = approved)) },
                        enabled = ready) { Text("Delete the entry from the service") }
                }
            }
        }
    }, confirmButton = { TextButton(onClick = dismiss) { Text("Close") } })
}

@Composable
private fun MemoryPreview(memory: Memory) {
    for (fact in memory.facts) {
        Text(fact.key.label + " · " + fact.value)
        Text("Source · " + fact.source.label + " · Version " + fact.source.revision)
    }
    Text("Markdown")
    Text(memory.markdown)
}
