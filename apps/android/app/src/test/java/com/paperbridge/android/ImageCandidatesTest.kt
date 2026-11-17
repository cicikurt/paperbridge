package com.paperbridge.android

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ImageCandidatesTest {
    private val box = ImageRegion(10, 20, 110, 40)
    private fun line(text: String, region: ImageRegion? = box) = RecognizedLine(text, region)

    @Test
    fun mapsOnlyExplicitLocatedLabelsAndRetainsLeadingZeroAndConflicts() {
        val candidates = imageCandidates(400, 300, listOf(
            line("Name: Alex Example"),
            line(" FULL NAME： Jordan Example "),
            line("Current status: 00123"),
            line("Unknown: ignore this"),
            line("School: Missing Region", null),
            line("School: Outside Image", box.copy(right = 401)),
            line("School: "),
        ))
        assertEquals(listOf(FactKey.NAME, FactKey.NAME, FactKey.status), candidates.map { it.key })
        assertEquals(listOf("Alex Example", "Jordan Example", "00123"), candidates.map { it.value })
        assertEquals(listOf(true, true, false), candidates.map { it.conflict })
        assertTrue(candidates.none { it.selected })
        assertTrue(imageCandidates(400, 300, emptyList()).isEmpty())
    }

    @Test
    fun limitsRecognizedCandidatesAndProjectsFitLetterboxing() {
        val lines = List(51) { line("School: Example University") }
        assertEquals(50, imageCandidates(400, 300, lines.take(50)).size)
        assertEquals(ImportProblem.CANDIDATES, assertThrows(ImageImportFailure::class.java) {
            imageCandidates(400, 300, lines)
        }.problem)

        val (offset, size) = previewRegion(400, 300, Size(800f, 300f), box)
        assertEquals(Offset(210f, 20f), offset)
        assertEquals(Size(100f, 20f), size)
        assertFalse(box.copy(bottom = 20).fits(400, 300))
    }
}
