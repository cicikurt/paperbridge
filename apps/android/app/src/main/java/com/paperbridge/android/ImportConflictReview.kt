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
        Text("选择${conflict.key.label}的值")
        for ((_, fact, shared) in conflict.existing) {
            val blocked = conflict.existing.any { it.shared && (it.fact.id != fact.id || fact.conflict) }
            Button(onClick = { choose(ImportChoice(conflict, fact.id)) }, enabled = enabled && !blocked) {
                Text("保留 ${fact.value}")
            }
            Text(fact.source.label + if (shared) " · 已纳入 Hub 同步" else "")
        }
        val hasShared = conflict.existing.any { it.shared }
        for (fact in conflict.incoming) {
            Button(onClick = { choose(ImportChoice(conflict, fact.id)) }, enabled = enabled && !hasShared) {
                Text("使用 ${fact.value}")
            }
            Text(fact.source.label)
        }
        if (hasShared) Text("替换用于同步的值前，请先在 Hub 设置处理。")
    }
}
