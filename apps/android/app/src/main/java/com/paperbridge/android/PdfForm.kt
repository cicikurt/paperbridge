package com.paperbridge.android

import com.tom_roush.pdfbox.contentstream.PDContentStream
import com.tom_roush.pdfbox.contentstream.operator.Operator
import com.tom_roush.pdfbox.cos.COSArray
import com.tom_roush.pdfbox.cos.COSBase
import com.tom_roush.pdfbox.cos.COSDictionary
import com.tom_roush.pdfbox.cos.COSName
import com.tom_roush.pdfbox.cos.COSObject
import com.tom_roush.pdfbox.cos.COSStream
import com.tom_roush.pdfbox.cos.COSString
import com.tom_roush.pdfbox.pdfparser.PDFStreamParser
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationWidget
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDTerminalField
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDTextField
import java.io.OutputStream
import java.util.Collections
import java.util.IdentityHashMap
import java.security.MessageDigest

internal data class PdfField(
    val name: String,
    val original: String,
    val page: Int?,
    val reason: String?,
    val maxLength: Int = 0,
    val fontSize: Float = 0f,
    val width: Float = 0f,
) {
    fun error(value: String): String? = when {
        reason != null -> reason
        value.isBlank() -> "Enter a value."
        value.any { it !in ' '..'~' } -> "Use basic Latin letters, numbers, or punctuation."
        value.length > maxLength -> "Use up to $maxLength characters."
        PDType1Font.HELVETICA.getStringWidth(value) * fontSize / 1000 > width -> "Shorten this value to fit the field."
        else -> null
    }
}

internal data class PdfForm(val fields: List<PdfField> = emptyList(), val blocked: String? = null)

internal data class PdfFormSnapshot(val pageCount: Int, val values: Map<String, PdfFieldSnapshot>)
internal data class PdfFieldSnapshot(val value: String, val flags: Int, val type: String, val widgets: List<PdfWidgetSnapshot>)
internal data class PdfWidgetSnapshot(val page: Int, val bounds: String, val appearance: List<String>?)

internal fun inspectPdfForm(document: PDDocument): PdfForm = try {
    PdfForm(collectFields(document).map { describe(it, document) })
} catch (error: PdfFailure) {
    PdfForm(blocked = error.message)
}

internal fun writePdfCopy(document: PDDocument, values: Map<String, String>, output: OutputStream): PdfFormSnapshot {
    val fields = collectFields(document)
    val byName = fields.associateBy { it.field.fullyQualifiedName }
    if (values.isEmpty()) throw PdfFailure("Approve each field you want to fill first.")
    for ((name, value) in values) {
        val entry = byName[name] ?: throw PdfFailure("The form fields changed.")
        describe(entry, document).error(value)?.let { throw PdfFailure("$name · $it") }
    }
    val before = snapshot(document, fields)
    // The default fixup supplies font resources for compatible forms that omit /DR.
    val editable = document.documentCatalog.acroForm
    editable.needAppearances = false
    for ((name, value) in values) {
        val field = editable.getField(name) as? PDTextField ?: throw PdfFailure("Could not find an approved field again.")
        field.value = value
    }
    document.save(output)
    return before
}

internal fun verifyPdfCopy(document: PDDocument, before: PdfFormSnapshot, values: Map<String, String>) {
    val fields = collectFields(document)
    val after = snapshot(document, fields)
    if (before.pageCount != after.pageCount || before.values.keys != after.values.keys) invalidCopy()
    for (entry in fields) {
        val name = entry.field.fullyQualifiedName
        val original = before.values.getValue(name)
        val written = after.values.getValue(name)
        val wanted = values[name]
        if (wanted == null) {
            if (written != original) invalidCopy()
        } else {
            val withOriginalAppearance = written.widgets.zip(original.widgets).map { (now, old) ->
                now.copy(appearance = old.appearance)
            }
            if (written.copy(value = original.value, widgets = withOriginalAppearance) != original ||
                written.widgets.size != original.widgets.size || written.value != wanted
            ) invalidCopy()
            val appearance = entry.widgets.single().widget.normalAppearanceStream ?: invalidCopy()
            val parser = PDFStreamParser(appearance as PDContentStream)
            parser.parse()
            val tokens = parser.tokens
            val drawn = tokens.indices.mapNotNull { index ->
                val operator = tokens[index] as? Operator ?: return@mapNotNull null
                if (operator.name == "TJ" || operator.name == "'" || operator.name == "\"") invalidCopy()
                if (operator.name == "Tj") (tokens.getOrNull(index - 1) as? COSString)?.string
                    ?: invalidCopy() else null
            }.joinToString("")
            val fonts = tokens.indices.mapNotNull { index ->
                if ((tokens[index] as? Operator)?.name == "Tf") tokens.getOrNull(index - 2) as? COSName
                else null
            }
            if (drawn != wanted || fonts.isEmpty() || fonts.any {
                val font = appearance.resources?.getFont(it)
                val encoding = font?.cosObject?.getDictionaryObject(COSName.ENCODING)
                font !is PDType1Font || font.name != "Helvetica" || font.isEmbedded ||
                    (encoding != null && (encoding as? COSName)?.name !in setOf("WinAnsiEncoding", "StandardEncoding"))
            }) {
                invalidCopy()
            }
        }
    }
}

private fun invalidCopy(): Nothing = throw PdfFailure("The filled copy could not be verified. No file was saved.")
private data class PdfWidget(val widget: PDAnnotationWidget, val page: Int)
private data class PdfIndexedField(val field: PDTerminalField, val widgets: List<PdfWidget>)

private fun collectFields(document: PDDocument): List<PdfIndexedField> {
    checkPages(document.numberOfPages)
    if (document.isEncrypted) throw PdfFailure("PaperBridge cannot fill encrypted or restricted PDFs.")
    val catalog = document.documentCatalog
    val rawForm = catalog.cosObject.getDictionaryObject(COSName.ACRO_FORM) as? COSDictionary
        ?: throw PdfFailure("This PDF does not have a supported fillable form.")
    if (rawForm.containsKey(COSName.XFA)) throw PdfFailure("PaperBridge cannot fill XFA forms.")
    inspectStructure(document)
    val roots = rawForm.getDictionaryObject(COSName.FIELDS) as? COSArray
        ?: throw PdfFailure("The PDF form has an invalid field structure.")
    val visited = identitySet<COSDictionary>()
    fun walk(tree: COSArray, depth: Int) {
        if (depth > 20) throw PdfFailure("The PDF form has too many levels of fields.")
        for (index in 0 until tree.size()) {
            val node = tree.getObject(index) as? COSDictionary ?: throw PdfFailure("The PDF form has an invalid field structure.")
            if (!visited.add(node) || visited.size > PDF_MAX_WIDGETS * 3) throw PdfFailure("The PDF form has duplicate or too many fields.")
            val children = node.getDictionaryObject(COSName.KIDS)
            if (children is COSArray) walk(children, depth + 1)
            else if (children != null) throw PdfFailure("The PDF form has an invalid field structure.")
        }
    }
    walk(roots, 1)
    val form = catalog.getAcroForm(null) ?: throw PdfFailure("This PDF does not have a supported fillable form.")
    val pages = IdentityHashMap<COSDictionary, Int>()
    for ((index, page) in document.pages.withIndex()) {
        for (widget in page.annotations.filterIsInstance<PDAnnotationWidget>()) {
            if (pages.put(widget.cosObject, index + 1) != null || pages.size > PDF_MAX_WIDGETS ||
                widget.page?.cosObject?.let { it !== page.cosObject } == true
            ) throw PdfFailure("Some form fields are linked to invalid or duplicate pages.")
        }
    }
    val names = mutableSetOf<String>()
    val indexed = identitySet<COSDictionary>()
    val fields = form.fieldTree.filterIsInstance<PDTerminalField>().map { field ->
        val name = field.fullyQualifiedName
        if (name.isNullOrBlank() || name.length > 300 || !names.add(name) ||
            names.size > PDF_MAX_WIDGETS || field.valueAsString.length > 2000
        ) throw PdfFailure("The PDF has duplicate field names or oversized fields.")
        val widgets = field.widgets.map { widget ->
            val page = pages[widget.cosObject]
            if (page == null || !indexed.add(widget.cosObject)) throw PdfFailure("A form field could not be linked to a single page.")
            PdfWidget(widget, page)
        }
        PdfIndexedField(field, widgets)
    }
    if (pages.keys.any { it !in indexed }) throw PdfFailure("Some PDF controls do not belong to a form field.")
    if (fields.isEmpty()) throw PdfFailure("This PDF has no supported fillable fields.")
    return fields
}

private val actionKeys = setOf(
    "A", "AA", "OpenAction", "JS", "JavaScript", "EmbeddedFiles", "EF", "FS", "AF", "RichMediaContent",
    "RichMediaSettings", "3DD", "Movie", "Sound", "Rendition", "Ref", "OPI",
)
private val actionNames = setOf(
    "JavaScript", "Launch", "SubmitForm", "ImportData", "GoToR", "GoToE", "URI", "EmbeddedFile", "Filespec",
    "FileAttachment", "RichMedia", "Movie", "Sound", "Screen", "3D",
)

private fun inspectStructure(document: PDDocument) {
    val objects = document.document.objects
    if (objects.size > 20_000) throw PdfFailure("This PDF has too many objects to process.")
    val seen = identitySet<COSBase>()
    fun visit(node: COSBase?, depth: Int) {
        if (node == null || !seen.add(node)) return
        if (depth > 50 || seen.size > 100_000) throw PdfFailure("This PDF is too complex to verify.")
        when (node) {
            is COSObject -> visit(node.getObject(), depth + 1)
            is COSName -> when (node.name) {
                "Sig" -> throw PdfFailure("PaperBridge cannot fill PDFs with signatures or signature fields.")
                in actionNames -> throw PdfFailure("PaperBridge cannot fill PDFs with active content or attachments.")
            }
            is COSDictionary -> {
                if (node is COSStream && listOf("F", "FFilter", "FDecodeParms").any { node.containsKey(COSName.getPDFName(it)) }) {
                    throw PdfFailure("PaperBridge cannot fill PDFs that refer to external data.")
                }
                for ((key, child) in node.entrySet()) {
                    when (key.name) {
                        "XFA" -> throw PdfFailure("PaperBridge cannot fill XFA forms.")
                        "Perms", "ByteRange" -> throw PdfFailure("PaperBridge cannot fill PDFs with signatures or signing restrictions.")
                        in actionKeys -> throw PdfFailure("PaperBridge cannot fill PDFs with active content or attachments.")
                    }
                    visit(child, depth + 1)
                }
            }
            is COSArray -> for (index in 0 until node.size()) visit(node.get(index), depth + 1)
        }
    }
    for (entry in objects) visit(entry, 0)
    visit(document.document.trailer, 0)
}

private val supportedAppearance = Regex("""\s*(?:0\s+0\s+0\s+rg|0\s+g)\s+/(?:Helvetica|Helv)\s+(\d+(?:\.\d+)?)\s+Tf\s*""")

private fun describe(entry: PdfIndexedField, document: PDDocument): PdfField {
    val (field, widgets) = entry
    val single = widgets.singleOrNull()
    val info = PdfField(field.fullyQualifiedName, field.valueAsString, single?.page, reason = null)
    fun unsupported(reason: String) = info.copy(reason = reason)
    if (field is PDTextField && (field.isPassword || field.isFileSelect)) {
        return unsupported("Password and file fields cannot be filled.").copy(original = "")
    }
    if (field.isReadOnly) return unsupported("Read-only field.")
    if (field !is PDTextField) return unsupported("This field type cannot be filled.")
    if (field.isMultiline || field.isComb || field.isRichText) return unsupported("Multiline, split-box, and rich text fields cannot be filled.")
    if (single == null) return unsupported("Fields with multiple controls or pages cannot be filled.")
    val widget = single.widget
    val page = document.getPage(single.page - 1)
    val rect = widget.rectangle ?: return unsupported("This field has no valid position.")
    val crop = page.cropBox
    if (widget.annotationFlags and 35 != 0 || page.rotation != 0 ||
        (widget.appearanceCharacteristics?.rotation ?: 0) != 0 ||
        !listOf(rect.lowerLeftX, rect.lowerLeftY, rect.upperRightX, rect.upperRightY).all(Float::isFinite) ||
        rect.width < 8 || rect.height < 8 || rect.lowerLeftX < crop.lowerLeftX || rect.lowerLeftY < crop.lowerLeftY ||
        rect.upperRightX > crop.upperRightX || rect.upperRightY > crop.upperRightY
    ) return unsupported("Hidden, rotated, or off-page fields cannot be filled.")
    val size = supportedAppearance.matchEntire(field.defaultAppearance.orEmpty())?.groupValues?.get(1)?.toFloatOrNull()
    if (size == null || size !in 8f..36f || size + 4 >= rect.height) return unsupported("The field’s font or size could not be verified.")
    return info.copy(maxLength = minOf(field.maxLen.takeIf { it > 0 } ?: 300, 300), fontSize = size, width = rect.width - 6)
}

private fun snapshot(document: PDDocument, fields: List<PdfIndexedField>) =
    PdfFormSnapshot(document.numberOfPages, fields.associate { (field, widgets) ->
        field.fullyQualifiedName to PdfFieldSnapshot(field.valueAsString, field.fieldFlags, field.fieldType, widgets.map { located ->
            val widget = located.widget
            val entry = widget.appearance?.normalAppearance
            val hashes = when {
                entry == null -> null
                entry.isStream -> listOf(appearanceHash(entry.appearanceStream.cosObject))
                else -> entry.subDictionary.entries.sortedBy { it.key.name }.map { (key, value) ->
                    key.name + appearanceHash(value.cosObject)
                } + widget.appearanceState?.name.orEmpty()
            }
            PdfWidgetSnapshot(located.page, widget.rectangle.toString(), hashes)
        })
    })

private fun appearanceHash(stream: COSStream): String {
    val digest = MessageDigest.getInstance("SHA-256")
    stream.createRawInputStream().use { input ->
        val bytes = ByteArray(4096)
        var total = 0
        while (true) {
            val count = input.read(bytes)
            if (count == -1) break
            total += count
            if (total > 512 * 1024) throw PdfFailure("The field’s appearance is too complex to verify.")
            digest.update(bytes, 0, count)
        }
    }
    return digest.digest().contentToString()
}

private fun <T> identitySet(): MutableSet<T> = Collections.newSetFromMap(IdentityHashMap<T, Boolean>())
