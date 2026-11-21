package com.paperbridge.android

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
            assertTrue(error?.message.orEmpty().contains("SHA-256 不匹配"))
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
            assertTrue(rejected.message.orEmpty().contains("资料版本或值已变化"))
            assertFalse(requireNotNull(rejected.edits[field.name]).approved)
            assertEquals(null, withContext(Dispatchers.Main) { model.beginSaveAs() })
            withContext(Dispatchers.Main) { model.cancel() }
        } finally {
            input.delete()
            database.close()
        }
    }

    private fun makeText(output: File, name: String) {
        PDDocument().use { document ->
            for (line in listOf("Name: $name", "Email: avery@example.test", "")) {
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
