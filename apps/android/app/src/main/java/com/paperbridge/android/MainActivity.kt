package com.paperbridge.android

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory

class MainActivity : ComponentActivity() {
    private val model by viewModels<TaskViewModel> {
        viewModelFactory {
            initializer {
                TaskViewModel(createSavedStateHandle(), FirebaseLocalModelAdapter(applicationContext))
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            PaperBridgeScreen(model) { startActivity(Intent(this, DiagnosticActivity::class.java)) }
        }
    }
}

@Composable
internal fun PaperBridgeScreen(model: TaskViewModel, openDiagnostics: () -> Unit) {
    val state by model.state.collectAsStateWithLifecycle()
    LifecycleResumeEffect(model) {
        model.enterForeground()
        onPauseOrDispose { model.leaveForeground() }
    }
    MaterialTheme {
        Scaffold { insets ->
            Column(Modifier.fillMaxSize().padding(insets).imePadding()) {
                Text(
                    "PaperBridge",
                    style = MaterialTheme.typography.headlineSmall,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                )
                TabRow(selectedTabIndex = state.page.ordinal) {
                    for (page in TaskPage.entries) {
                        Tab(
                            selected = state.page == page,
                            onClick = { model.select(page) },
                            text = { Text(page.label) },
                        )
                    }
                }
                val scroll = key(state.page) { rememberScrollState() }
                Column(
                    Modifier.fillMaxWidth().verticalScroll(scroll).padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    when (state.page) {
                        TaskPage.TASK -> TaskContent(state, model)
                        TaskPage.MEMORY -> {
                            Text("临时草稿", style = MaterialTheme.typography.titleLarge)
                            Text("草稿仅保留在当前运行的应用中。")
                            OutlinedTextField(
                                value = state.draft,
                                onValueChange = model::editDraft,
                                label = { Text("草稿内容") },
                                modifier = Modifier.fillMaxWidth(),
                                minLines = 3,
                                maxLines = 6,
                            )
                        }
                        TaskPage.SETTINGS -> {
                            Text("端侧模型", style = MaterialTheme.typography.titleLarge)
                            Text(state.capability.label)
                            state.downloadProgress?.let { Text(it) }
                            Button(onClick = model::checkModel, enabled = state.canCheck) {
                                Text("检查模型")
                            }
                            if (state.capability == ModelStatus.DOWNLOADABLE) {
                                Button(onClick = model::downloadModel, enabled = state.canCheck) {
                                    Text("下载模型")
                                }
                            }
                            Button(onClick = openDiagnostics, enabled = !state.sdkBusy) { Text("打开模型诊断") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TaskContent(state: TaskUiState, model: TaskViewModel) {
    val focus = LocalFocusManager.current
    Text("从短文提取地点", style = MaterialTheme.typography.titleLarge)
    OutlinedTextField(
        value = state.input,
        onValueChange = model::editInput,
        label = { Text("任务文本") },
        modifier = Modifier.fillMaxWidth(),
        minLines = 2,
        maxLines = 4,
        readOnly = state.phase == TaskPhase.RUNNING,
    )
    Text(state.capability.label)
    when (state.phase) {
        TaskPhase.IDLE -> Text("空闲")
        TaskPhase.RUNNING -> Text("正在端侧提取…")
        TaskPhase.CANCELLED -> Text("已取消")
        TaskPhase.INTERRUPTED -> Text("已中断")
        TaskPhase.FINISHED -> state.result?.let { result ->
            Text(result.message)
            result.suggestion?.let { Text(it, style = MaterialTheme.typography.titleMedium) }
            if (result.outcome == Outcome.success) {
                Text("来源 ${result.source} · ${result.elapsedMs} ms")
                Text("模型 ${result.modelVersion ?: "未能读取"}")
            }
        }
    }
    if (state.phase == TaskPhase.RUNNING) {
        Button(onClick = model::cancel) { Text("取消") }
    } else {
        if (state.sdkBusy) Text("端侧模型正在收尾，请稍后重试。")
        Button(
            onClick = {
                focus.clearFocus()
                model.start()
            },
            enabled = state.canStart,
        ) { Text("开始端侧提取") }
    }
    Button(onClick = { model.select(TaskPage.MEMORY) }) { Text("继续手动编辑") }
}
