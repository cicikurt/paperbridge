package com.paperbridge.android

import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextReplacement
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.SavedStateHandle
import androidx.room.Room
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class ImageReviewScreenTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()
    private lateinit var database: MemoryDatabase
    private lateinit var task: TaskViewModel
    private lateinit var memory: MemoryViewModel
    private lateinit var importer: ImageImportViewModel
    private val uri = Uri.parse("content://test/pb019")
    private val region = ImageRegion(10, 20, 90, 35)
    private val lines = listOf(
        RecognizedLine("Name: Alex Example", region),
        RecognizedLine("School: Example University", region.copy(top = 45, bottom = 60)),
    )
    private val image by lazy { ImportImage("image:" + "f".repeat(64), "PNG", Bitmap.createBitmap(120, 100, Bitmap.Config.ARGB_8888)) }

    @After
    fun closeRoom() {
        if (::database.isInitialized) database.close()
    }

    @Test
    fun confirmsOnlyEditedSelectionWithSourceAndRetriesOneLocalWrite() {
        var attempts = 0
        start(save = { repository, id, facts ->
            attempts++
            if (attempts == 1) throw MemoryFailure(ErrorCode.STORAGE_FAILED)
            repository.save(id, facts, 0)
        })
        importImage()
        await(ImportPhase.REVIEW)
        assertTrue(runBlocking { database.memory().activeNotes().isEmpty() })
        node("确认图片事实").performScrollTo().assertIsNotEnabled()
        press("高亮姓名来源")
        node("高亮来源：Name: Alex Example").performScrollTo().assertIsDisplayed()
        chooseNameAndSubject()
        choose("保存范围 · 请选择", "保存到本机")
        node("姓名候选值").performScrollTo().performTextReplacement("   ")
        press("确认图片事实")
        node("请选择需要保存的有效值（最多 2000 个字符）和主体。").performScrollTo().assertIsDisplayed()
        assertEquals(0, attempts)
        node("姓名候选值").performScrollTo().performTextReplacement("Alex Example Reviewed")
        press("确认图片事实")
        node("本机保存失败，请重试。").performScrollTo().assertIsDisplayed()
        assertEquals("Alex Example Reviewed", importer.state.value.review?.candidates?.first()?.value)
        press("确认图片事实")
        compose.waitUntil(5_000) { memory.state.value.entries.size == 1 && importer.state.value.phase == ImportPhase.IDLE }
        assertEquals(2, attempts)
        val stored = memory.state.value.entries.single()
        assertEquals(1, stored.note.memory.revision)
        assertEquals("Alex Example Reviewed", stored.fact.value)
        assertEquals(image.id, stored.fact.source.id)
        val imported = node("姓名 · Alex Example Reviewed · 查看来源")
        imported.performScrollTo().assertIsDisplayed()
        press("来源详情")
        compose.onNodeWithText("Name: Alex Example · 值经修正", substring = true).assertIsDisplayed()
        runBlocking {
            val notes = database.memory().activeNotes()
            assertEquals(1, notes.size)
            assertFalse(notes.single().markdown.contains("Example University"))
            assertFalse(notes.single().markdown.contains("content://"))
            assertEquals(1, database.memory().projections().size)
            assertTrue(database.memory().pending().isEmpty())
        }
        press("关闭", scroll = false)
        compose.runOnIdle { memory.delete(stored) }
        compose.waitUntil(5_000) { memory.state.value.entries.isEmpty() }
        imported.assertDoesNotExist()
    }

    @Test
    fun pickerPauseEndsTaskAndStaleIdRejectsWholeBatch() {
        start()
        press("当前任务", scroll = false)
        press("开始手动任务")
        press("记忆", scroll = false)
        compose.runOnIdle { assertTrue(importer.beginPicker()) }
        compose.activityRule.scenario.moveToState(Lifecycle.State.STARTED)
        compose.runOnIdle {
            assertNull(task.state.value.manualTask)
            importer.picked(uri)
            assertEquals(ImportPhase.PICKER, importer.state.value.phase)
        }
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        await(ImportPhase.REVIEW)
        chooseNameAndSubject()
        compose.onNodeWithContentDescription("勾选学校").performScrollTo().performClick()
        choose("保存范围 · 请选择", "仅本次")
        node("确认图片事实").performScrollTo().assertIsNotEnabled()
        press("前往当前任务")
        press("开始手动任务")
        press("记忆", scroll = false)
        selectTaskScope("保存范围 · 仅本次")
        press("当前任务", scroll = false)
        press("开始新手动任务")
        press("记忆", scroll = false)
        press("确认图片事实")
        node("原手动任务已结束。请开始任务或重新选择保存范围。").performScrollTo().assertIsDisplayed()
        assertTrue(task.state.value.manualTask!!.facts.isEmpty())

        selectTaskScope("保存范围 · 请选择")
        press("确认图片事实")
        press("当前任务", scroll = false)
        node("姓名 · Alex Example").performScrollTo().assertIsDisplayed()
        node("学校 · Example University").performScrollTo().assertIsDisplayed()
        assertTrue(task.state.value.manualTask!!.facts.all { it.source.id == image.id })
        press("结束手动任务")
        assertNull(task.state.value.manualTask)
        runBlocking {
            assertTrue(database.memory().activeNotes().isEmpty())
            assertTrue(database.memory().projections().isEmpty())
            assertTrue(database.memory().pending().isEmpty())
        }
    }

    @Test
    fun readFailureTimeoutBusyCancellationAndLateSdkCompletionAreRecoverable() {
        var permissionDenied = true
        var pending: CancellableContinuation<List<RecognizedLine>>? = null
        start(
            read = {
                if (permissionDenied) throw ImageImportFailure(ImportProblem.READ)
                image
            },
            ocr = ImageOcr {
                if (pending != null) throw ImageImportFailure(ImportProblem.BUSY)
                suspendCancellableCoroutine { pending = it }
            },
            timeoutMs = 800,
        )
        importImage()
        await(ImportPhase.ERROR)
        assertEquals(ImportProblem.READ.message, importer.state.value.message)
        compose.runOnIdle { permissionDenied = false }
        importImage()
        await(ImportPhase.ERROR)
        assertEquals(ImportProblem.TIMEOUT.message, importer.state.value.message)
        press("重试识别")
        await(ImportPhase.ERROR)
        assertEquals(ImportProblem.BUSY.message, importer.state.value.message)
        compose.runOnIdle {
            pending!!.resume(lines)
            pending = null
        }
        await(ImportPhase.ERROR)

        compose.runOnIdle {
            importer.retry()
            pending!!.resumeWithException(IllegalStateException("test OCR failure"))
            pending = null
        }
        await(ImportPhase.ERROR)
        assertEquals(ImportProblem.OCR.message, importer.state.value.message)

        compose.runOnIdle {
            importer.retry()
            importer.cancel()
            pending!!.resume(lines)
            pending = null
            assertTrue(importer.beginPicker())
            importer.picked(uri)
            pending!!.resume(listOf(RecognizedLine("Name: Jordan Example", region)))
            pending = null
        }
        await(ImportPhase.REVIEW)
        assertEquals("Jordan Example", importer.state.value.review!!.candidates.single().value)
        assertTrue(runBlocking { database.memory().activeNotes().isEmpty() })
    }

    private fun start(
        read: suspend (Uri) -> ImportImage = { image },
        ocr: ImageOcr = ImageOcr { lines },
        save: suspend (MemoryRepository, String, List<Fact>) -> Unit = { repository, id, facts ->
            repository.save(id, facts, 0)
        },
        timeoutMs: Long = 30_000,
    ) {
        database = Room.inMemoryDatabaseBuilder(compose.activity, MemoryDatabase::class.java).build()
        val repository = MemoryRepository(database)
        task = TaskViewModel(SavedStateHandle(), OfflineModel)
        memory = MemoryViewModel(repository)
        importer = ImageImportViewModel(read, ocr, { id, facts -> save(repository, id, facts) }, timeoutMs)
        compose.setContent { PaperBridgeScreen(task, memory, importer, openDiagnostics = {}) }
        press("记忆", scroll = false)
    }

    private fun importImage() = compose.runOnIdle {
        assertTrue(importer.beginPicker())
        importer.picked(uri)
    }

    private fun chooseNameAndSubject() {
        compose.onNodeWithContentDescription("勾选姓名").performScrollTo().performClick()
        choose("主体 · 请选择", "示例")
    }

    private fun selectTaskScope(label: String) = choose(label, "仅本次")

    private fun choose(label: String, option: String) {
        node(label).performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        node(option).performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun await(phase: ImportPhase) = compose.waitUntil(5_000) { importer.state.value.phase == phase }
    private fun node(text: String) = compose.onNodeWithText(text)
    private fun press(text: String, scroll: Boolean = true) {
        if (scroll) node(text).performScrollTo()
        node(text).performClick()
    }

    private object OfflineModel : LocalModelAdapter {
        override val configured = false
        override suspend fun check() = ModelStatus.NOT_CONFIGURED
        override suspend fun download(onProgress: (String) -> Unit) = error("not configured")
        override suspend fun extractLocation(input: String): LocalModelResponse = error("not configured")
    }
}
