package com.paperbridge.android

import androidx.lifecycle.SavedStateHandle
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withContext
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class TaskViewModelTest {
    @Before
    fun setMain() = Dispatchers.setMain(StandardTestDispatcher())

    @After
    fun resetMain() = Dispatchers.resetMain()

    @Test
    fun validatesInputAndAllowsManualUseWithoutConfiguration() = runTest {
        val adapter = FakeAdapter(configured = false)
        val model = TaskViewModel(SavedStateHandle(), adapter)
        model.enterForeground()
        for (input in listOf(" ", "a".repeat(501))) {
            model.editInput(input)
            model.start()
            assertEquals(Outcome.needs_user, model.state.value.result?.outcome)
            assertEquals(ErrorCode.INVALID_INPUT, model.state.value.result?.code)
        }
        model.editInput(PASSAGE)
        model.start()
        assertEquals(Outcome.unavailable, model.state.value.result?.outcome)
        assertEquals(ErrorCode.UNAVAILABLE, model.state.value.result?.code)
        assertFalse(model.state.value.canStart)
        model.select(TaskPage.MEMORY)
        model.editDraft("Manual draft")
        model.select(TaskPage.SETTINGS)
        assertEquals("Manual draft", model.state.value.draft)
        assertEquals(ModelStatus.NOT_CONFIGURED, model.state.value.capability)
        assertEquals(0, adapter.calls)
    }

    @Test
    fun checksAndDownloadsOnlyAfterUserRequestsDownload() = runTest {
        val adapter = FakeAdapter(status = ModelStatus.DOWNLOADABLE)
        val model = TaskViewModel(SavedStateHandle(), adapter)
        model.enterForeground()
        runCurrent()
        assertEquals(ModelStatus.DOWNLOADABLE, model.state.value.capability)
        assertEquals(0, adapter.downloads)
        model.editInput(PASSAGE)
        model.start()
        assertEquals(ErrorCode.UNAVAILABLE, model.state.value.result?.code)
        model.downloadModel()
        assertEquals(ModelStatus.DOWNLOADING, model.state.value.capability)
        runCurrent()
        assertEquals("Download completed", model.state.value.downloadProgress)
        assertEquals(ModelStatus.READY, model.state.value.capability)
        assertEquals(1, adapter.downloads)
        assertEquals(0, adapter.calls)
    }

    @Test
    fun capabilityErrorAndTimeoutStillAllowManualEditing() = runTest {
        val adapter = FakeAdapter().apply { checkError = true }
        val model = TaskViewModel(SavedStateHandle(), adapter)
        model.enterForeground()
        runCurrent()
        assertEquals(ModelStatus.CHECK_FAILED, model.state.value.capability)
        adapter.checkError = false
        adapter.pendingCheck = CompletableDeferred()
        model.checkModel()
        runCurrent()
        advanceTimeBy(CHECK_TIMEOUT_MS)
        runCurrent()
        assertEquals(ModelStatus.CHECK_FAILED, model.state.value.capability)
        model.editDraft("Fictional draft")
        assertEquals("Fictional draft", model.state.value.draft)
        assertEquals(0, adapter.calls)
    }

    @Test
    fun acceptsOnlyAnOnDeviceValueFoundInTheInputAndKeepsDraft() = runTest {
        val adapter = FakeAdapter()
        val model = TaskViewModel(SavedStateHandle(), adapter)
        model.enterForeground()
        runCurrent()
        model.editInput(PASSAGE)
        model.editDraft("Original draft")
        model.start()
        runCurrent()
        assertEquals(Outcome.success, model.state.value.result?.outcome)
        assertEquals("Paris", model.state.value.result?.suggestion)
        assertEquals(ModelSource.ON_DEVICE, model.state.value.result?.source)
        assertEquals("Original draft", model.state.value.draft)
        model.editInput("Meet in Parisian restaurants.")
        assertNull(model.state.value.result)
        model.start()
        runCurrent()
        assertEquals(Outcome.needs_user, model.state.value.result?.outcome)
        model.editInput(PASSAGE)
        for (text in listOf(null, "", "Lyon", "Paris\nLondon", "Paris, London")) {
            adapter.response = local(text)
            model.start()
            runCurrent()
            assertEquals(Outcome.needs_user, model.state.value.result?.outcome)
            assertNull(model.state.value.result?.suggestion)
        }
        model.editInput("Meet in Paris and London.")
        adapter.response = local("Paris and London")
        model.start()
        runCurrent()
        assertEquals(Outcome.needs_user, model.state.value.result?.outcome)
        assertNull(model.state.value.result?.suggestion)
        model.editInput(PASSAGE)
        for (source in listOf(null, ModelSource.IN_CLOUD)) {
            adapter.response = local("Paris").copy(source = source)
            model.start()
            runCurrent()
            assertEquals(Outcome.rejected, model.state.value.result?.outcome)
            assertEquals(ErrorCode.REJECTED, model.state.value.result?.code)
            assertNull(model.state.value.result?.suggestion)
        }
    }

    @Test
    fun sdkFailureAndTimeoutDiscardResultsAndAllowAnExplicitRetry() = runTest {
        val adapter = FakeAdapter().apply { inferenceError = true }
        val model = TaskViewModel(SavedStateHandle(), adapter)
        model.enterForeground()
        runCurrent()
        model.editInput(PASSAGE)
        model.start()
        runCurrent()
        assertEquals(ErrorCode.UNAVAILABLE, model.state.value.result?.code)
        adapter.inferenceError = false
        val late = CompletableDeferred<LocalModelResponse>()
        adapter.pending = late
        model.start()
        runCurrent()
        advanceTimeBy(INFERENCE_TIMEOUT_MS)
        runCurrent()
        assertEquals(ErrorCode.UNAVAILABLE, model.state.value.result?.code)
        assertTrue(model.state.value.sdkBusy)
        assertNull(model.state.value.result?.suggestion)
        late.complete(local("Paris"))
        runCurrent()
        assertEquals(ErrorCode.UNAVAILABLE, model.state.value.result?.code)
        adapter.pending = null
        model.start()
        runCurrent()
        assertEquals("Paris", model.state.value.result?.suggestion)
        assertEquals(3, adapter.calls)
    }

    @Test
    fun cancelAndBackgroundInvalidateSlowRequestsWithoutRestarting() = runTest {
        val adapter = FakeAdapter()
        val model = TaskViewModel(SavedStateHandle(), adapter)
        model.enterForeground()
        runCurrent()
        model.editInput(PASSAGE)
        model.editDraft("Fictional draft")
        for (phase in listOf(TaskPhase.CANCELLED, TaskPhase.INTERRUPTED)) {
            val late = CompletableDeferred<LocalModelResponse>()
            adapter.pending = late
            val before = adapter.calls
            val checksBefore = adapter.checks
            model.start()
            model.start()
            runCurrent()
            assertEquals(before + 1, adapter.calls)
            if (phase == TaskPhase.CANCELLED) model.cancel() else model.leaveForeground()
            assertEquals(phase, model.state.value.phase)
            assertTrue(model.state.value.sdkBusy)
            model.start()
            if (phase == TaskPhase.INTERRUPTED) model.enterForeground()
            late.complete(local("Paris"))
            runCurrent()
            assertEquals(phase, model.state.value.phase)
            assertEquals(before + 1, adapter.calls)
            assertEquals(checksBefore + if (phase == TaskPhase.INTERRUPTED) 1 else 0, adapter.checks)
            assertNull(model.state.value.result)
            assertEquals("Fictional draft", model.state.value.draft)
        }
        adapter.pending = null
        model.start()
        runCurrent()
        assertEquals("Paris", model.state.value.result?.suggestion)
        assertEquals(3, adapter.calls)
    }

    @Test
    fun restoresOnlyPageAndInterruptionMetadata() = runTest {
        val adapter = FakeAdapter()
        val saved = SavedStateHandle()
        val original = TaskViewModel(saved, adapter)
        original.enterForeground()
        runCurrent()
        original.editInput(PASSAGE)
        original.editDraft("Private draft")
        original.select(TaskPage.MEMORY)
        adapter.pending = CompletableDeferred()
        original.start()
        runCurrent()
        original.leaveForeground()
        adapter.pending?.complete(local("Paris"))
        runCurrent()

        assertEquals(setOf("task_page", "task_interruption_pending"), saved.keys())
        val restored = TaskViewModel(saved, adapter)
        restored.enterForeground()
        runCurrent()
        assertEquals(TaskPage.MEMORY, restored.state.value.page)
        assertEquals(TaskPhase.INTERRUPTED, restored.state.value.phase)
        assertEquals("", restored.state.value.input)
        assertEquals("", restored.state.value.draft)
        assertNull(restored.state.value.result)
        val cold = TaskViewModel(SavedStateHandle(), adapter)
        cold.enterForeground()
        runCurrent()
        assertEquals(TaskPage.TASK, cold.state.value.page)
        assertEquals(TaskPhase.IDLE, cold.state.value.phase)
        assertEquals(1, adapter.calls)
    }

    private class FakeAdapter(
        override val configured: Boolean = true,
        var status: ModelStatus = ModelStatus.READY,
    ) : LocalModelAdapter {
        var response = local("Paris.")
        var pending: CompletableDeferred<LocalModelResponse>? = null
        var pendingCheck: CompletableDeferred<ModelStatus>? = null
        var inferenceError = false
        var checkError = false
        var checks = 0
        var calls = 0
        var downloads = 0

        override suspend fun check(): ModelStatus {
            checks++
            check(!checkError)
            return pendingCheck?.await() ?: status
        }

        override suspend fun download(onProgress: (String) -> Unit) {
            downloads++
            status = ModelStatus.READY
            onProgress("Download completed")
        }

        override suspend fun extractLocation(input: String): LocalModelResponse {
            calls++
            check(!inferenceError)
            return pending?.let { withContext(NonCancellable) { it.await() } } ?: response
        }
    }

    private companion object {
        const val PASSAGE = "The meeting is in Paris."

        fun local(text: String?) = LocalModelResponse(text, ModelSource.ON_DEVICE, 10, "test-model")
    }
}
