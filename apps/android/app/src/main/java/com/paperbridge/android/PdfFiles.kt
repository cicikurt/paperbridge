package com.paperbridge.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import androidx.annotation.RequiresApi
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

internal const val PDF_MIME = "application/pdf"
internal const val PDF_MAX_BYTES = 8L * 1024 * 1024
internal const val PDF_MAX_PAGES = 50
internal const val PDF_MAX_WIDGETS = 100
internal class PdfFailure(message: String) : Exception(message)

internal data class PdfCandidate(
    val key: FactKey,
    val page: Int,
    val line: Int,
    val excerpt: String,
    val original: String,
    val value: String = original,
    val selected: Boolean = false,
)

internal data class PdfLocation(val digest: String, val page: Int)

internal fun Source.pdfLocation(): PdfLocation? {
    val digest = id.removePrefix("pdf:")
    if (digest == id || !digest.matches(Regex("[0-9a-f]{64}"))) return null
    val page = label.substringAfterLast(" · SHA-256 $digest · PDF 第 ", "")
        .substringBefore(" 页").toIntOrNull() ?: return null
    return PdfLocation(digest, page).takeIf { page in 1..PDF_MAX_PAGES }
}

internal data class PdfInput(val uri: Uri, val name: String, val digest: String)
internal data class PdfText(
    val pageCount: Int,
    val emptyPages: List<Int>,
    val candidates: List<PdfCandidate>,
    val lines: List<DocumentLine> = emptyList(),
)
internal data class PdfReview(
    val input: PdfInput,
    val text: PdfText? = null,
    val form: PdfForm? = null,
)

@RequiresApi(35)
internal class PdfFiles(private val context: Context) {
    private val resolver = context.contentResolver

    init {
        PDFBoxResourceLoader.init(context)
    }

    suspend fun open(uri: Uri, filling: Boolean, location: PdfLocation?, automatic: Boolean = false): PdfReview =
        access(uri, location?.digest) { file, digest ->
            val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null }
                ?.replace(Regex("[\\p{Cc}\\u202a-\\u202e\\u2066-\\u2069]"), " ")
                ?.trim()?.take(160)?.takeIf { it.isNotEmpty() } ?: "PDF"
            val input = PdfInput(uri, name, digest)
            if (filling) {
                PdfReview(input, form = load(file).use(::inspectPdfForm))
            } else {
                PdfReview(input, text = renderer(file).use { extract(it, automatic) })
            }
        }

    suspend fun preview(input: PdfInput, page: Int): Bitmap =
        access(input.uri, input.digest) { file, _ ->
            renderer(file).use { renderer ->
                checkPages(renderer.pageCount)
                if (page !in 1..renderer.pageCount) throw PdfFailure("来源页已不可用，请重新选择原件。")
                renderer.openPage(page - 1).use {
                    if (it.width <= 0 || it.height <= 0) throw PdfFailure("PDF 页面尺寸无效。")
                    val scale = minOf(1f, 900f / maxOf(it.width, it.height))
                    val bitmap = Bitmap.createBitmap(
                        (it.width * scale).toInt().coerceAtLeast(1),
                        (it.height * scale).toInt().coerceAtLeast(1),
                        Bitmap.Config.ARGB_8888,
                    )
                    bitmap.eraseColor(Color.WHITE)
                    it.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    bitmap
                }
            }
        }

    suspend fun checkSource(input: PdfInput) = access(input.uri, input.digest) { _, _ -> Unit }

    suspend fun prepare(input: PdfInput, values: Map<String, String>): ByteArray =
        access(input.uri, input.digest) { file, _ ->
            val output = ByteArrayOutputStream()
            val original = load(file).use { writePdfCopy(it, values, output) }
            if (output.size().toLong() !in 1..PDF_MAX_BYTES) throw PdfFailure("填写后的副本超出大小限制。")
            val bytes = output.toByteArray()
            PDDocument.load(bytes.inputStream(), scratch()).use { verifyPdfCopy(it, original, values) }
            bytes
        }

    suspend fun deliver(input: PdfInput, output: ByteArray, target: Uri, validate: suspend () -> Unit) {
        withContext(Dispatchers.IO) {
            if (target == input.uri) throw PdfFailure("请选择一个新文件，原件不会被覆盖。")
            var ownsOutput = false
            try {
                val empty = resolver.openInputStream(target)?.use { it.read() == -1 } == true
                if (!empty) throw PdfFailure("目标已有内容或无法回读，请选择新文件。")
                ownsOutput = true
                checkSource(input)
                validate()
                val expected = resolver.openOutputStream(target, "wt")?.use { to ->
                    output.inputStream().use { from -> transfer(from, to) }
                } ?: throw PdfFailure("所选位置无法写入。")
                val delivered = resolver.openInputStream(target)?.use { transfer(it) }
                if (delivered != expected) throw PdfFailure("已保存文件回读不一致。")
                checkSource(input)
                validate()
            } catch (error: Exception) {
                if (ownsOutput) runCatching { DocumentsContract.deleteDocument(resolver, target) }
                throw error
            }
        }
    }

    private suspend fun extract(renderer: PdfRenderer, automatic: Boolean): PdfText {
        checkPages(renderer.pageCount)
        val empty = mutableListOf<Int>()
        val files = mutableListOf<PdfCandidate>()
        val lines = mutableListOf<DocumentLine>()
        for (index in 0 until renderer.pageCount) {
            currentCoroutineContext().ensureActive()
            renderer.openPage(index).use { page ->
                val content = page.textContents.joinToString("\n") { it.text }
                if (content.isBlank()) empty += index + 1
                if (content.length > 40_000) throw PdfFailure("单页文字超过处理限制。")
                content.lineSequence().forEachIndexed { line, text ->
                    if (automatic) {
                        if (text.isNotBlank()) lines += DocumentLine(index + 1, line + 1, text)
                        return@forEachIndexed
                    }
                    val (key, value) = labeledFact(text) ?: return@forEachIndexed
                    if (files.size >= 50) throw PdfFailure("PDF 事实候选超过 50 条。")
                    files += PdfCandidate(key, index + 1, line + 1, text.trim().take(256), value)
                }
            }
        }
        return PdfText(renderer.pageCount, empty, files, lines)
    }

    private suspend fun <T> access(
        uri: Uri,
        expected: String?,
        block: suspend (ParcelFileDescriptor, String) -> T,
    ): T = withContext(Dispatchers.IO) {
        try {
            val source = resolver.openFileDescriptor(uri, "r") ?: throw PdfFailure("PDF 无法打开，请重新选取。")
            source.use {
                val seekable = try {
                    rewind(source)
                    true
                } catch (error: ErrnoException) {
                    if (error.errno != OsConstants.ESPIPE) throw error
                    false
                }
                val file = if (seekable) source else spoolInMemory(source)
                try {
                    val digest = fingerprint(file)
                    if (expected != null && expected != digest) throw PdfFailure("PDF 内容已变化，SHA-256 不匹配。请重新选择原件。")
                    val value = block(file, digest)
                    if (fingerprint(file) != digest) throw PdfFailure("读取期间 PDF 内容改变，请重新选取。")
                    value
                } finally {
                    if (file !== source) file.close()
                }
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: SecurityException) {
            throw PdfFailure("PDF 需要密码或读取授权失效，请重新选取。")
        }
    }

    private suspend fun spoolInMemory(source: ParcelFileDescriptor): ParcelFileDescriptor {
        val memory = Os.memfd_create("paperbridge-pdf", OsConstants.MFD_CLOEXEC)
        try {
            val output = ParcelFileDescriptor.AutoCloseOutputStream(ParcelFileDescriptor.dup(memory))
            read(source) { from -> output.use { to -> transfer(from, to) } }
            return ParcelFileDescriptor.dup(memory)
        } finally {
            Os.close(memory)
        }
    }

    private suspend fun fingerprint(file: ParcelFileDescriptor): String {
        rewind(file)
        return read(file) {
            val magic = ByteArray(5)
            if (it.read(magic) != magic.size || magic.decodeToString() != "%PDF-") {
                throw PdfFailure("选择的文件不是受支持的 PDF。")
            }
            rewind(file)
            val size = Os.lseek(file.fileDescriptor, 0, OsConstants.SEEK_END)
            if (size !in 1..PDF_MAX_BYTES) throw PdfFailure("PDF 超过 8 MiB 或内容为空。")
            Os.lseek(file.fileDescriptor, (size - 2048).coerceAtLeast(0), OsConstants.SEEK_SET)
            val tail = ByteArray(minOf(size, 2048).toInt())
            val count = it.read(tail)
            if (count <= 0 || !tail.decodeToString(0, count).trimEnd().endsWith("%%EOF")) {
                throw PdfFailure("PDF 已损坏或未完整下载。")
            }
            rewind(file)
            transfer(it)
        }
    }

    private fun renderer(file: ParcelFileDescriptor): PdfRenderer {
        rewind(file)
        val descriptor = ParcelFileDescriptor.dup(file.fileDescriptor)
        return try {
            PdfRenderer(descriptor)
        } catch (error: Exception) {
            descriptor.close()
            throw error
        }
    }

    private fun load(file: ParcelFileDescriptor): PDDocument {
        rewind(file)
        return read(file) { PDDocument.load(it, scratch()) }
    }

    private fun scratch(): MemoryUsageSetting =
        MemoryUsageSetting.setupMainMemoryOnly(PDF_MAX_BYTES * 4)

    private fun rewind(file: ParcelFileDescriptor) = Os.lseek(file.fileDescriptor, 0, OsConstants.SEEK_SET)

    private inline fun <T> read(file: ParcelFileDescriptor, block: (InputStream) -> T): T =
        ParcelFileDescriptor.AutoCloseInputStream(ParcelFileDescriptor.dup(file.fileDescriptor)).use(block)

    private suspend fun transfer(input: InputStream, output: OutputStream? = null): String {
        val hash = MessageDigest.getInstance("SHA-256")
        val bytes = ByteArray(16_384)
        var total = 0L
        while (true) {
            currentCoroutineContext().ensureActive()
            val size = input.read(bytes)
            if (size == -1) break
            total += size
            if (total > PDF_MAX_BYTES) throw PdfFailure("PDF 超过 8 MiB。")
            hash.update(bytes, 0, size)
            output?.write(bytes, 0, size)
        }
        return hash.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }
}

internal fun checkPages(count: Int) {
    if (count !in 1..PDF_MAX_PAGES) throw PdfFailure("PDF 页数须在 1 到 $PDF_MAX_PAGES 之间。")
}
