package com.paperbridge.android

import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable

@Composable
internal fun ImportConflictReview(
    conflicts: List<ImportConflict>,
    enabled: Boolean,
    choose: (ImportChoice) -> Unit,
) {
    for (conflict in conflicts) {
        Text("Choose a value for ${conflict.key.label}")
        for ((_, fact, shared) in conflict.existing) {
            val blocked = conflict.existing.any { it.shared && (it.fact.id != fact.id || fact.conflict) }
            Button(onClick = { choose(ImportChoice(conflict, fact.id)) }, enabled = enabled && !blocked) {
                Text("Keep ${fact.value}")
            }
            Text(fact.source.label + if (shared) " · Included in sync" else "")
        }
        val hasShared = conflict.existing.any { it.shared }
        for (fact in conflict.incoming) {
            Button(onClick = { choose(ImportChoice(conflict, fact.id)) }, enabled = enabled && !hasShared) {
                Text("Use ${fact.value}")
            }
            Text(fact.source.label)
        }
        if (hasShared) Text("Review the synced value in Device sync before replacing it.")
    }
}
