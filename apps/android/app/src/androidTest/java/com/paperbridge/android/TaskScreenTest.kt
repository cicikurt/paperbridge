package com.paperbridge.android

import android.content.Intent
import android.os.ParcelFileDescriptor
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.lifecycle.SavedStateHandle
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class TaskScreenTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun cancelAndBackgroundDiscardLateResultsUntilExplicitRestart() {
        val adapter = SlowAdapter()
        val model = TaskViewModel(SavedStateHandle(), adapter)
        val database = Room.inMemoryDatabaseBuilder(compose.activity, MemoryDatabase::class.java).build()
        val memory = MemoryViewModel(MemoryRepository(database))
        compose.setContent { PaperBridgeScreen(model, memory, openDiagnostics = {}) }
        compose.onNodeWithText("记忆").performClick()
        compose.onNodeWithText("草稿内容").performTextInput("Fictional draft")
        compose.onNodeWithText("当前任务").performClick()
        compose.onNodeWithText("任务文本").performTextInput("The meeting is in Paris.")

        compose.onNodeWithText("开始端侧提取").performClick()
        compose.onNodeWithText("正在端侧提取…").assertIsDisplayed()
        compose.onNodeWithText("取消").performClick()
        compose.onNodeWithText("已取消").assertIsDisplayed()
        compose.onNodeWithText("开始端侧提取").assertIsNotEnabled()
        adapter.response.complete(LOCAL_RESULT)
        compose.onNodeWithText("已取消").assertIsDisplayed()
        compose.onNodeWithText("Paris").assertDoesNotExist()
        compose.onNodeWithText("开始端侧提取").assertIsEnabled()

        adapter.response = CompletableDeferred()
        compose.onNodeWithText("开始端侧提取").performClick()
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val home = instrumentation.uiAutomation.executeShellCommand("input keyevent KEYCODE_HOME")
        ParcelFileDescriptor.AutoCloseInputStream(home).use { it.readBytes() }
        compose.waitUntil(5_000) { model.state.value.phase == TaskPhase.INTERRUPTED }
        val context = instrumentation.targetContext
        context.startActivity(Intent(context, ComponentActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        })
        compose.waitUntil(5_000) { model.state.value.foreground }
        compose.onNodeWithText("已中断").assertIsDisplayed()
        adapter.response.complete(LOCAL_RESULT)
        compose.onNodeWithText("已中断").assertIsDisplayed()
        compose.onNodeWithText("Paris").assertDoesNotExist()
        compose.runOnIdle { assertEquals(2, adapter.calls) }

        compose.onNodeWithText("开始端侧提取").performClick()
        compose.onNodeWithText("待核对建议").assertIsDisplayed()
        compose.onNodeWithText("Paris").assertIsDisplayed()
        compose.onNodeWithText("来源 ON_DEVICE · 12 ms").assertIsDisplayed()
        compose.onNodeWithText("继续手动编辑").performClick()
        compose.onNodeWithText("Fictional draft").performScrollTo().assertIsDisplayed()
        compose.runOnIdle { assertEquals(3, adapter.calls) }
    }

    private class SlowAdapter : LocalModelAdapter {
        override val configured = true
        var response = CompletableDeferred<LocalModelResponse>()
        var calls = 0

        override suspend fun check() = ModelStatus.READY

        override suspend fun download(onProgress: (String) -> Unit) = Unit

        override suspend fun extractLocation(input: String): LocalModelResponse {
            calls++
            return withContext(NonCancellable) { response.await() }
        }
    }

    private companion object {
        val LOCAL_RESULT = LocalModelResponse("Paris", ModelSource.ON_DEVICE, 12, "test-model")
    }
}
