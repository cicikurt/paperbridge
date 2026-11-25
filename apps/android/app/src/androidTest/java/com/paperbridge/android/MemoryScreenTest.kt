package com.paperbridge.android

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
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
        press("Saved info")
        enter("Search saved info", "00123")
        node("Needs review").performScrollTo().assertIsDisplayed()
        entryAction("Edit")
        enter("Value", "UNSAVED_EDIT")

        runBlocking { repository.save("original", listOf(first.copy(value = "00456")), 1) }
        press("Save on this device")
        compose.waitUntil(5_000) { memory.state.value.error == ErrorCode.CONFLICT }
        node("This entry changed. Reload it and check again.").performScrollTo().assertIsDisplayed()
        node("UNSAVED_EDIT").performScrollTo().assertIsDisplayed()
        press("Reload saved version")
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
            assertEquals(remote.source, MemoryContract.decodeMemory(payload).facts.single().source)
        }
        waitForFacts(2)
        press("Saved info")
        enter("Search saved info", "示手")
        entryAction("View source")
        node("演示手机").assertIsDisplayed()
        node("Open original").assertDoesNotExist()
        node("content://", substring = true).assertDoesNotExist()
        press("Close", scroll = false)
        enter("Search saved info", "PB020_UNKNOWN")
        entryAction("View source")
        node("Unknown source device").assertIsDisplayed()
        node("Open original").assertDoesNotExist()
    }

    @Test
    fun taskOnlyFactsStayOutOfRoomAndClearOnEndCancelReplacementAndBackground() {
        open()
        runBlocking { repository.save("ordinary", listOf(testFact("ORDINARY_FACT")), 0) }
        waitForFacts(1)

        for (action in listOf("End task", "Start a new task")) {
            if (task.state.value.manualTask == null) press("Start a temporary task")
            addTemporaryFact()
            press(action)
            node("TEMP_ONLY", substring = true).assertDoesNotExist()
        }
        addTemporaryFact()
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        press("Start a temporary task")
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
        press("Add to this task")
        press("Enter by hand")
        enter("Value", "TEMP_ONLY")
        press("This task only")
        press("Start")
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

    private fun press(text: String, scroll: Boolean = text !in listOf("Saved info", "Start")) {
        val button = node(text)
        if (scroll) button.performScrollTo()
        button.performClick()
    }

    private fun entryAction(action: String) {
        compose.onNodeWithContentDescription("More options for Current status").performScrollTo().performClick()
        node(action).performClick()
    }

    private fun enter(label: String, text: String) = node(label).performScrollTo().performTextReplacement(text)

    private object OfflineAdapter : LocalModelAdapter {
        override val configured = false
        override suspend fun check() = ModelStatus.NOT_CONFIGURED
        override suspend fun download(onProgress: (String) -> Unit) = error("not configured")
        override suspend fun extractLocation(input: String): LocalModelResponse = error("not configured")
    }
}
