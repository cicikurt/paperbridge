package com.paperbridge.android

import android.graphics.Bitmap
import android.net.Uri
import android.os.SystemClock
import androidx.test.platform.app.InstrumentationRegistry
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.zip.CRC32
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ImageDecodeTest {
    @Test
    fun realBundledOcrReadsBothFixturesWithNormalizedCoordinates() = runBlocking {
        val ocr = BundledImageOcr()
        for (fixture in listOf("pb019-proof.png", "pb019-transverse.jpg")) {
            val bytes = asset(fixture)
            val image = decodeImportImage(bytes)
            val bitmap = image.bitmap
            val hash = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
            assertEquals("image:$hash", image.id)
            assertEquals(1040, bitmap.width)
            assertEquals(720, bitmap.height)
            val red = bitmap.getPixel(36, 36)
            val blue = bitmap.getPixel(1000, 680)
            assertTrue(red shr 16 and 255 > 200 && red and 255 < 50)
            assertTrue(blue and 255 > 200 && blue shr 16 and 255 < 50)

            val started = SystemClock.elapsedRealtime()
            val lines = withContext(Dispatchers.Main) { withTimeout(30_000) { ocr.recognize(bitmap) } }
            val candidates = imageCandidates(bitmap.width, bitmap.height, lines).sortedBy { it.region.top }
            assertEquals(listOf("Alex Example", "Example University", "00123"), candidates.map { it.value })
            candidates.forEachIndexed { index, candidate ->
                val expectedTop = 215 + index * 120
                assertTrue(candidate.region.top in expectedTop..expectedTop + 49)
            }
            println("PB019 $fixture OCR: ${SystemClock.elapsedRealtime() - started} ms")
        }
    }

    @Test
    fun rejectsUnsupportedTruncatedOverLimitAndMultiFrameBeforeOcr() {
        val png = asset("pb019-proof.png")
        val jpeg = asset("pb019-transverse.jpg")
        fun rejects(problem: ImportProblem, bytes: ByteArray) {
            assertEquals(problem, assertThrows(ImageImportFailure::class.java) { decodeImportImage(bytes) }.problem)
        }

        rejects(ImportProblem.FORMAT, "GIF89a".toByteArray())
        rejects(ImportProblem.FORMAT, png.copyOf(png.size - 1))
        rejects(ImportProblem.FORMAT, jpeg.copyOf(jpeg.size - 2))
        rejects(ImportProblem.FORMAT, jpeg + jpeg)
        rejects(ImportProblem.FORMAT, png.copyOf().also { it[20] = (it[20].toInt() xor 1).toByte() })
        val animation = ByteBuffer.allocate(20).putInt(8).put("acTL".toByteArray()).putInt(2).putInt(0)
        animation.putInt(CRC32().apply { update(animation.array(), 4, 12) }.value.toInt())
        rejects(ImportProblem.FORMAT, png.copyOfRange(0, 33) + animation.array() + png.copyOfRange(33, png.size))
        rejects(ImportProblem.SIZE, ByteArray(5 * 1024 * 1024 + 1))
        rejects(ImportProblem.SIZE, png(2100, 2000))
        rejects(ImportProblem.SIZE, png(4097, 10))
        val sampled = decodeImportImage(png(3000, 1000)).bitmap
        assertEquals(1500, sampled.width)
        assertEquals(500, sampled.height)
    }

    @Test
    fun failedContentProviderReadHasRecoverableError() = runBlocking {
        val resolver = InstrumentationRegistry.getInstrumentation().targetContext.contentResolver
        val error = runCatching {
            readImportImage(resolver, Uri.parse("content://com.paperbridge.invalid/no-grant"))
        }.exceptionOrNull()
        assertEquals(ImportProblem.READ, (error as? ImageImportFailure)?.problem)
    }

    private fun png(width: Int, height: Int): ByteArray {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        return ByteArrayOutputStream().use { out ->
            try {
                check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, out))
                out.toByteArray()
            } finally {
                bitmap.recycle()
            }
        }
    }

    private fun asset(name: String): ByteArray =
        InstrumentationRegistry.getInstrumentation().context.assets.open("pb019/$name").use { it.readBytes() }
}
