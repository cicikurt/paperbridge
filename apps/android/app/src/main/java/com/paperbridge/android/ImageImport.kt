package com.paperbridge.android

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import androidx.exifinterface.media.ExifInterface
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.zip.CRC32
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

internal enum class ImportProblem(val message: String) {
    READ("Could not read the photo. Choose another or enter details by hand."),
    FORMAT("Choose a complete PNG or JPEG image."),
    SIZE("Choose an image up to 5 MiB, 4 million pixels, and 4,096 px on each side."),
    BUSY("The previous photo is still processing. Try again in a moment."),
    TIMEOUT("The photo took too long to process. Try again or enter details by hand."),
    OCR("Could not read details on this device. Try again or enter them by hand."),
    EMPTY("No labeled details found. Choose another photo or enter them by hand."),
    CANDIDATES("Choose a photo with less text."),
}

internal class ImageImportFailure(val problem: ImportProblem) : Exception(problem.name)
internal data class ImportImage(val id: String, val format: String, val bitmap: Bitmap)
internal data class ImageRegion(val left: Int, val top: Int, val right: Int, val bottom: Int) {
    fun fits(width: Int, height: Int): Boolean =
        left >= 0 && top >= 0 && right > left && bottom > top && right <= width && bottom <= height
}
internal data class RecognizedLine(val text: String, val region: ImageRegion?)

private const val MAX_BYTES = 5 * 1024 * 1024

internal suspend fun readImportImage(resolver: ContentResolver, uri: Uri): ImportImage =
    withContext(Dispatchers.IO) {
        val bytes = try {
            resolver.openInputStream(uri)?.use { stream ->
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val count = stream.read(buffer)
                    if (count < 0) break
                    if (out.size() + count > MAX_BYTES) fail(ImportProblem.SIZE)
                    out.write(buffer, 0, count)
                }
                out.toByteArray()
            } ?: fail(ImportProblem.READ)
        } catch (_: IOException) {
            fail(ImportProblem.READ)
        } catch (_: SecurityException) {
            fail(ImportProblem.READ)
        }
        decodeImportImage(bytes)
    }

internal fun decodeImportImage(bytes: ByteArray): ImportImage {
    if (bytes.size > MAX_BYTES) fail(ImportProblem.SIZE)
    val format = when {
        bytes.size >= pngSignature.size && pngSignature.indices.all { bytes[it] == pngSignature[it] } -> {
            validatePng(bytes)
            "PNG"
        }
        bytes.size >= 2 && bytes.u8(0) == 0xff && bytes.u8(1) == 0xd8 -> {
            validateJpeg(bytes)
            "JPEG"
        }
        else -> fail(ImportProblem.FORMAT)
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    val (width, height) = bounds.outWidth to bounds.outHeight
    if (width <= 0 || height <= 0) fail(ImportProblem.FORMAT)
    if (width > 4096 || height > 4096 || width.toLong() * height > 4_000_000L) fail(ImportProblem.SIZE)
    val sample = if (maxOf(width, height) > 2048) 2 else 1

    val bitmap = try {
        if (Build.VERSION.SDK_INT >= 28) {
            // ImageDecoder applies EXIF and rejects partial images by default.
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(bytes))) { decoder, _, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                decoder.setTargetSampleSize(sample)
            }
        } else {
            val options = BitmapFactory.Options().apply { inSampleSize = sample }
            val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: fail(ImportProblem.FORMAT)
            val exif = ExifInterface(ByteArrayInputStream(bytes))
            val matrix = Matrix().apply {
                if (exif.isFlipped) postScale(-1f, 1f)
                postRotate(exif.rotationDegrees.toFloat())
            }
            if (matrix.isIdentity) decoded else {
                Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
                    .also { if (it !== decoded) decoded.recycle() }
            }
        }
    } catch (_: IOException) {
        fail(ImportProblem.FORMAT)
    } catch (_: IllegalArgumentException) {
        fail(ImportProblem.FORMAT)
    }
    val digest = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    return ImportImage("image:$digest", format, bitmap)
}

private val pngSignature = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)

private fun validatePng(bytes: ByteArray) {
    val input = ByteBuffer.wrap(bytes).apply { position(pngSignature.size) }
    val crc = CRC32()
    var first = true
    var hasData = false
    while (input.remaining() >= 12) {
        val length = input.int
        if (length < 0 || length > input.remaining() - 8) fail(ImportProblem.FORMAT)
        val offset = input.position()
        val type = String(bytes, offset, 4, Charsets.US_ASCII)
        if (first && (type != "IHDR" || length != 13)) fail(ImportProblem.FORMAT)
        if (type == "acTL" || type == "fcTL" || type == "fdAT") fail(ImportProblem.FORMAT)
        first = false
        crc.reset()
        crc.update(bytes, offset, length + 4)
        input.position(offset + 4 + length)
        if (input.int != crc.value.toInt()) fail(ImportProblem.FORMAT)
        if (type == "IDAT") hasData = true
        if (type == "IEND" && length == 0 && hasData && !input.hasRemaining()) return
        if (type == "IEND") break
    }
    fail(ImportProblem.FORMAT)
}

private fun validateJpeg(bytes: ByteArray) {
    var pos = 2
    var inScan = false
    var hasScan = false
    while (pos < bytes.size) {
        if (inScan) {
            while (pos < bytes.size && bytes.u8(pos) != 0xff) pos++
        }
        if (pos >= bytes.size || bytes.u8(pos++) != 0xff) break
        while (pos < bytes.size && bytes.u8(pos) == 0xff) pos++
        if (pos == bytes.size) break
        val marker = bytes.u8(pos++)
        if (inScan && (marker == 0 || marker in 0xd0..0xd7)) continue
        if (marker == 0xd9 && hasScan && pos == bytes.size) return
        if (marker == 0 || marker in 0xd0..0xd9 || pos + 2 > bytes.size) break
        val length = (bytes.u8(pos) shl 8) or bytes.u8(pos + 1)
        if (length < 2 || pos + length > bytes.size) break
        inScan = marker == 0xda
        hasScan = hasScan || inScan
        pos += length
    }
    fail(ImportProblem.FORMAT)
}

private fun ByteArray.u8(index: Int) = this[index].toInt() and 255
private fun fail(problem: ImportProblem): Nothing = throw ImageImportFailure(problem)

internal fun interface ImageOcr {
    suspend fun recognize(bitmap: Bitmap): List<RecognizedLine>
}

internal class BundledImageOcr : ImageOcr {
    // The ML Kit task cannot be cancelled. Its completion owns the SDK and bitmap lifetime.
    private var pendingBitmap: Bitmap? = null

    override suspend fun recognize(bitmap: Bitmap): List<RecognizedLine> = suspendCancellableCoroutine { continuation ->
        if (pendingBitmap != null) {
            continuation.resumeWithException(ImageImportFailure(ImportProblem.BUSY))
            return@suspendCancellableCoroutine
        }
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        pendingBitmap = bitmap
        try {
            recognizer.process(InputImage.fromBitmap(bitmap, 0)).addOnCompleteListener { task ->
                recognizer.close()
                pendingBitmap = null
                if (continuation.isActive) {
                    continuation.resumeWith(runCatching {
                        task.result.textBlocks.flatMap { block ->
                            block.lines.map { line ->
                                RecognizedLine(line.text, line.boundingBox?.let {
                                    ImageRegion(it.left, it.top, it.right, it.bottom)
                                })
                            }
                        }
                    })
                }
            }
        } catch (error: Exception) {
            recognizer.close()
            pendingBitmap = null
            continuation.resumeWithException(error)
        }
    }
}
