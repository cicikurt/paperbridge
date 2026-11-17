package com.paperbridge.android

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.SavedStateHandle
import androidx.room.Room
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class MemoryScreenTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()
    private lateinit var database: MemoryDatabase
    private lateinit var repository: MemoryRepository
    private lateinit var memory: MemoryViewModel
    private lateinit var task: TaskViewModel
    private val saved = SavedStateHandle()

    @After
    fun closeRoom() {
        if (::database.isInitialized) database.close()
    }

    @Test
    fun showsSourceAndRetainsStaleEditUntilExplicitReload() {
        open()
        val first = testFact("00123")
        runBlocking {
            repository.save("original", listOf(first), 0)
            repository.save("another", listOf(testFact("55555", id = "other")), 0)
        }
        waitForFacts(2)
        press("记忆")
        enter("搜索事实键、值或来源", "00123")
        node("需复核").performScrollTo().assertIsDisplayed()
        press("编辑")
        enter("事实值", "UNSAVED_EDIT")

        runBlocking { repository.save("original", listOf(first.copy(value = "00456")), 1) }
        press("确认保存到本机")
        compose.waitUntil(5_000) { memory.state.value.error == ErrorCode.CONFLICT }
        node("版本已变更，请重新加载并核对。").performScrollTo().assertIsDisplayed()
        node("UNSAVED_EDIT").performScrollTo().assertIsDisplayed()
        press("重新加载已保存版本")
        compose.waitUntil(5_000) { memory.state.value.editor?.value == "00456" }
        node("00456").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun displaysKnownAndUnknownRemoteDevicesWithoutAnOriginalLink() {
        open()
        val remote = testFact("PB020_REMOTE").copy(source = Source("remote-source", "演示资料", 1, false))
        val unknown = testFact("PB020_UNKNOWN", id = "unknown").copy(source = Source("unknown-source", "虚构资料", 2, false))
        runBlocking {
            repository.save("remote", listOf(remote), 0, enqueue = true, sourceDevices = mapOf(remote.source.id to "演示手机"))
            repository.save("unknown", listOf(unknown), 0, sourceDevices = mapOf(unknown.source.id to null))
            val payload = database.memory().pending().single().payload
            assertFalse(payload.contains("演示手机"))
            assertFalse(payload.contains("content://"))
            assertEquals(remote.source, MemoryContract.decodeSync(payload).memory.facts.single().source)
        }
        waitForFacts(2)
        press("记忆")
        enter("搜索事实键、值或来源", "示手")
        press("来源详情")
        node("演示手机").assertIsDisplayed()
        node("打开原件").assertDoesNotExist()
        node("content://", substring = true).assertDoesNotExist()
        press("关闭", scroll = false)
        enter("搜索事实键、值或来源", "PB020_UNKNOWN")
        press("来源详情")
        node("来源设备未知").assertIsDisplayed()
        node("打开原件").assertDoesNotExist()
    }

    @Test
    fun taskOnlyFactsStayOutOfRoomAndClearOnEndCancelReplacementAndBackground() {
        open()
        runBlocking { repository.save("ordinary", listOf(testFact("ORDINARY_FACT")), 0) }
        waitForFacts(1)

        for (action in listOf("结束手动任务", "取消手动任务", "开始新手动任务")) {
            if (task.state.value.manualTask == null) press("开始手动任务")
            addTemporaryFact()
            press(action)
            node("TEMP_ONLY", substring = true).assertDoesNotExist()
        }
        addTemporaryFact()
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        press("开始手动任务")
        node("TEMP_ONLY", substring = true).assertDoesNotExist()
        assertNull(saved.get<String>("TEMP_ONLY"))
        assertTrue(saved.keys().all { it == "task_page" || it == "task_interruption_pending" })
        runBlocking {
            assertEquals(listOf("ordinary"), database.memory().activeNotes().map { it.id })
            assertEquals(listOf("ordinary"), database.memory().projections().map { it.noteId })
            assertTrue(database.memory().pending().isEmpty())
        }
    }

    private fun addTemporaryFact() {
        press("添加仅本次资料")
        press("添加事实")
        enter("事实值", "TEMP_ONLY")
        press("仅本次")
        press("当前任务")
        node("TEMP_ONLY", substring = true).performScrollTo().assertIsDisplayed()
    }

    private fun open() {
        database = Room.inMemoryDatabaseBuilder(compose.activity, MemoryDatabase::class.java).build()
        repository = MemoryRepository(database)
        memory = MemoryViewModel(repository)
        task = TaskViewModel(saved, OfflineAdapter)
        compose.setContent { PaperBridgeScreen(task, memory, openDiagnostics = {}) }
    }

    private fun waitForFacts(count: Int) = compose.waitUntil(5_000) { memory.state.value.entries.size == count }

    private fun node(text: String, substring: Boolean = false) = compose.onNodeWithText(text, substring = substring)

    private fun press(text: String, scroll: Boolean = text !in listOf("记忆", "当前任务")) {
        val button = node(text)
        if (scroll) button.performScrollTo()
        button.performClick()
    }

    private fun enter(label: String, text: String) = node(label).performScrollTo().performTextReplacement(text)

    private object OfflineAdapter : LocalModelAdapter {
        override val configured = false
        override suspend fun check() = ModelStatus.NOT_CONFIGURED
        override suspend fun download(onProgress: (String) -> Unit) = error("not configured")
        override suspend fun extractLocation(input: String): LocalModelResponse = error("not configured")
    }
}
