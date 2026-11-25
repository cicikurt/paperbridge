package com.paperbridge.android

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.net.Uri
import androidx.annotation.RequiresApi
import androidx.room.Room
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import com.tom_roush.pdfbox.cos.COSName
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.PDResources
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDAcroForm
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDTextField
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

@RequiresApi(35)
@SdkSuppress(minSdkVersion = 35)
class PdfProductTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun narrativePdfIsSavedAutomaticallyDeduplicatedAndAvailableForFilling() = runBlocking {
        val database = Room.inMemoryDatabaseBuilder(context, MemoryDatabase::class.java).build()
        val input = File.createTempFile("pb-narrative-", ".pdf", context.cacheDir)
        val form = File.createTempFile("pb-narrative-form-", ".pdf", context.cacheDir)
        try {
            val repository = MemoryRepository(database)
            val model = PdfViewModel(PdfFiles(context), repository) { prompt ->
                val (name, school) = when {
                    "Avery Late is applying." in prompt -> {
                        repository.erase()
                        "Avery Late" to "First University"
                    }
                    "Avery Revised is applying." in prompt -> "Avery Revised" to "Second University"
                    else -> "Avery Sample" to "First University"
                }
                assertTrue("$name is applying." in prompt)
                LocalModelResponse("""[{"key":"name","value":"$name","lineId":0},
                    {"key":"school","value":"$school","lineId":0},
                    {"key":"school","value":"Not in the file","lineId":0}]""", ModelSource.ON_DEVICE, 1, null)
            }
            suspend fun importName(name: String): PdfState {
                makeText(input, name, narrative = true)
                withContext(Dispatchers.Main) {
                    assertTrue(model.beginPicker(PdfMode.AUTO_IMPORT))
                    model.picked(Uri.fromFile(input))
                }
                return withTimeout(15_000) { model.state.first { it.phase in setOf(PdfPhase.REVIEW, PdfPhase.IDLE) } }
            }
            assertEquals("New entries saved on this device · 2", importName("Avery Sample").message)
            val old = repository.pdfFacts().single { it.fact.key == FactKey.NAME }
            assertEquals("Avery Sample", old.fact.value)
            assertTrue(old.fact.source.label.contains("Avery Sample is applying."))
            assertEquals(1, old.fact.source.pdfLocation()?.page)
            assertEquals("New entries saved on this device · 0", importName("Avery Sample").message)
            val conflicts = importName("Avery Revised").conflicts
            assertEquals(listOf(FactKey.NAME, FactKey.school), conflicts.map { it.key })
            val conflict = conflicts.first()
            assertEquals("Avery Sample", conflict.existing.single().fact.value)
            assertEquals("Avery Revised", conflict.incoming.single().value)
            for ((index, group) in conflicts.withIndex()) {
                withContext(Dispatchers.Main) {
                    model.resolveImport(ImportChoice(group, group.incoming.single().id))
                }
                withTimeout(15_000) {
                    model.state.first {
                        it.phase != PdfPhase.BUSY && it.conflicts.size == conflicts.size - index - 1
                    }
                }
            }
            assertTrue(requireNotNull(repository.get(old.noteId)).memory.facts.none { it.confirmed })
            assertEquals("Second University", repository.pdfFacts().single { it.fact.key == FactKey.school }.fact.value)
            assertTrue(database.memory().pending().isEmpty())

            makeForm(form)
            withContext(Dispatchers.Main) {
                assertTrue(model.beginPicker(PdfMode.FILL))
                model.picked(Uri.fromFile(form))
            }
            val preview = withTimeout(15_000) { model.state.first { it.phase == PdfPhase.REVIEW } }
            val field = requireNotNull(preview.review?.form).fields.first()
            val binding = preview.availableFacts.single { it.fact.key == FactKey.NAME }
            assertEquals("Avery Revised", binding.fact.value)
            withContext(Dispatchers.Main) { model.edit(field, binding.fact.value, binding) }
            assertEquals("Avery Revised", model.state.value.edits[field.name]?.value)
            assertEquals("Saved information was removed or reset. Choose the file again.", importName("Avery Late").message)
            assertTrue(repository.pdfFacts().isEmpty())
        } finally {
            input.delete()
            form.delete()
            database.close()
        }
    }

    @Test
    fun narrativeImageUsesOcrRegionAndAcceptsOnlyOnDeviceCandidates() = runBlocking {
        val database = Room.inMemoryDatabaseBuilder(context, MemoryDatabase::class.java).build()
        val bitmap = Bitmap.createBitmap(1200, 250, Bitmap.Config.ARGB_8888)
        try {
            val sentence = "Avery Sample is studying Art."
            Canvas(bitmap).apply {
                drawColor(Color.WHITE)
                drawText(sentence, 40f, 110f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.BLACK
                    textSize = 52f
                })
            }
            val repository = MemoryRepository(database)
            var source = ModelSource.IN_CLOUD
            val model = ImageImportViewModel(
                read = { ImportImage("image:${"a".repeat(64)}", "PNG", bitmap) },
                ocr = BundledImageOcr(),
                save = { _, _ -> error("The manual save path should not run") },
                generate = { prompt ->
                    assertTrue(sentence in prompt)
                    LocalModelResponse("""[{"key":"major","value":"Art","lineId":0}]""", source, 1, null)
                },
                repository = repository,
            )
            suspend fun importImage() {
                withContext(Dispatchers.Main) {
                    model.enterForeground()
                    assertTrue(model.beginPicker(automatic = true))
                    model.picked(Uri.parse("content://paperbridge.test/narrative"))
                }
            }
            importImage()
            withTimeout(15_000) { model.state.first { it.phase == ImportPhase.ERROR } }
            assertTrue(repository.pdfFacts().isEmpty())
            source = ModelSource.ON_DEVICE
            importImage()
            val result = withTimeout(15_000) { model.state.first { it.phase == ImportPhase.IDLE } }
            assertEquals("New entries saved on this device · 1", result.message)
            val fact = repository.pdfFacts().single().fact
            assertEquals("Art", fact.value)
            assertTrue(fact.confirmed)
            assertTrue(fact.source.label.contains("Image area ["))
            assertTrue(fact.source.label.contains(sentence))
            assertTrue(database.memory().pending().isEmpty())
        } finally {
            bitmap.recycle()
            database.close()
        }
    }

    @Test
    fun readSourcePagesAndRejectReplacingTheSameFile() = runBlocking {
        val files = PdfFiles(context)
        val input = File.createTempFile("pb038-text-", ".pdf", context.cacheDir)
        try {
            makeText(input, "Avery Sample")
            val original = files.open(Uri.fromFile(input), false, null)
            val text = requireNotNull(original.text)
            assertEquals(3, text.pageCount)
            assertEquals(listOf(3), text.emptyPages)
            assertEquals(listOf(1, 2), text.candidates.map { it.page })
            assertEquals(listOf("Avery Sample", "avery@example.test"), text.candidates.map { it.value })
            assertEquals(listOf(1, 1), text.candidates.map { it.line })
            val digest = original.input.digest
            val source = Source("pdf:$digest", "样例.pdf · SHA-256 $digest · PDF 第 2 页，第 1 行 · 摘录：Email", 1, true)
            assertEquals(PdfLocation(digest, 2), source.pdfLocation())
            files.preview(original.input, 2).recycle()
            makeText(input, "Avery Changed")
            val error = runCatching { files.open(Uri.fromFile(input), false, PdfLocation(original.input.digest, 2)) }.exceptionOrNull()
            assertTrue(error?.message.orEmpty().contains("does not match the original PDF"))
        } finally {
            input.delete()
        }
    }

    @Test
    fun verifiedCopyKeepsOriginalAndRejectsLengthAndInvalidGlyphs() = runBlocking {
        val files = PdfFiles(context)
        val input = File.createTempFile("pb038-form-", ".pdf", context.cacheDir)
        val target = File.createTempFile("pb038-export-", ".pdf", context.cacheDir)
        try {
            makeForm(input)
            val original = input.readBytes()
            val review = files.open(Uri.fromFile(input), true, null)
            val form = requireNotNull(review.form)
            assertEquals(null, form.blocked)
            val name = form.fields.first()
            assertEquals("Avery Before", name.original)
            assertEquals(null, name.reason)
            for (invalid in listOf("Avery 漢", "A".repeat(17))) {
                assertTrue(runCatching { files.prepare(review.input, mapOf(name.name to invalid)) }.exceptionOrNull() is PdfFailure)
            }
            val copy = files.prepare(review.input, mapOf("Full name" to "Avery After"))
            assertTrue(runCatching {
                files.deliver(review.input, copy, review.input.uri) { error("source cannot be a target") }
            }.exceptionOrNull() is PdfFailure)
            assertArrayEquals(original, input.readBytes())
            files.deliver(review.input, copy, Uri.fromFile(target)) { }
            assertArrayEquals(copy, target.readBytes())
            val delivered = requireNotNull(files.open(Uri.fromFile(target), true, null).form)
            assertEquals(listOf("Avery After", "00041", "KEEP"), delivered.fields.map { it.original })
            assertArrayEquals(original, input.readBytes())
        } finally {
            input.delete()
            target.delete()
        }
    }

    @Test
    fun changingTheStoredRevisionRevokesThePdfApprovalBeforePreparingCopy() = runBlocking {
        val database = Room.inMemoryDatabaseBuilder(context, MemoryDatabase::class.java).build()
        val input = File.createTempFile("pb038-approved-", ".pdf", context.cacheDir)
        try {
            val files = PdfFiles(context)
            val repository = MemoryRepository(database)
            val fact = confirmedFact(FactKey.NAME, Subject.self, "Avery After")
            val old = repository.save("pdf-fact", listOf(fact), 0)
            makeForm(input)
            val model = PdfViewModel(files, repository)
            withContext(Dispatchers.Main) {
                assertTrue(model.beginPicker(PdfMode.FILL))
                model.picked(Uri.fromFile(input))
            }
            val state = withTimeout(15_000) { model.state.first { it.phase == PdfPhase.REVIEW } }
            val field = requireNotNull(state.review?.form).fields.first()
            val binding = state.availableFacts.single()
            withContext(Dispatchers.Main) {
                model.edit(field, binding.fact.value, binding)
                model.approve(field, true)
            }
            assertTrue(requireNotNull(model.state.value.edits[field.name]).approved)
            repository.save(old.id, listOf(fact.copy(value = "Avery Revised")), old.revision)
            withContext(Dispatchers.Main) { model.prepareCopy() }
            val rejected = withTimeout(15_000) { model.state.first { it.phase == PdfPhase.REVIEW } }
            assertNotNull(rejected.message)
            assertTrue(rejected.message.orEmpty().contains("Saved information changed"))
            assertFalse(requireNotNull(rejected.edits[field.name]).approved)
            assertEquals(null, withContext(Dispatchers.Main) { model.beginSaveAs() })
            withContext(Dispatchers.Main) { model.cancel() }
        } finally {
            input.delete()
            database.close()
        }
    }

    private fun makeText(output: File, name: String, narrative: Boolean = false) {
        PDDocument().use { document ->
            val school = if (name == "Avery Revised") "Second University" else "First University"
            val lines = if (narrative) listOf("$name is applying. Studies at $school.", "Avery can be reached at avery@example.test.", "")
                else listOf("Name: $name", "Email: avery@example.test", "")
            for (line in lines) {
                val page = PDPage(PDRectangle.LETTER)
                document.addPage(page)
                if (line.isNotEmpty()) PDPageContentStream(document, page).use { canvas ->
                    canvas.beginText()
                    canvas.setFont(PDType1Font.HELVETICA, 12f)
                    canvas.newLineAtOffset(50f, 740f)
                    canvas.showText(line)
                    canvas.endText()
                }
            }
            document.save(output)
        }
    }

    private fun makeForm(output: File) {
        PDDocument().use { document ->
            val page = PDPage(PDRectangle.LETTER)
            document.addPage(page)
            val form = PDAcroForm(document)
            document.documentCatalog.acroForm = form
            form.defaultResources = PDResources().apply { put(COSName.getPDFName("Helv"), PDType1Font.HELVETICA) }
            form.defaultAppearance = "0 0 0 rg /Helv 12 Tf"
            for ((index, item) in listOf("Full name" to "Avery Before", "Student code" to "00041", "Reference" to "KEEP").withIndex()) {
                val (name, value) = item
                val field = PDTextField(form)
                field.partialName = name
                if (name == "Full name") field.maxLen = 16
                val widget = field.widgets.single()
                widget.rectangle = PDRectangle(42f, 660f - index * 40, 240f, 24f)
                widget.page = page
                page.annotations.add(widget)
                form.fields.add(field)
                field.value = value
            }
            document.save(output)
        }
    }
}
