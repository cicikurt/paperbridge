package com.paperbridge.android

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

@Serializable
internal data class Source(
    val id: String,
    val label: String,
    val revision: Long,
    val available: Boolean,
)

@Serializable
internal enum class FactKey(val label: String) {
    @SerialName("name") NAME("Name"),
    email("Email"), school("School"), major("Major"), enrollmentDate("Enrollment date"), status("Current status"),
}

@Serializable
internal enum class Subject(val label: String) {
    self("Me"), other("Someone else"), example("Example only"),
}

@Serializable
internal data class Fact(
    val id: String,
    val key: FactKey,
    val value: String,
    val subject: Subject,
    val confirmed: Boolean,
    val conflict: Boolean,
    val sensitive: Boolean,
    val context: String,
    val validUntil: String,
    val source: Source,
)

@Serializable
internal data class Memory(
    val schemaVersion: Int = 1,
    val id: String,
    val revision: Long,
    val markdown: String,
    val facts: List<Fact>,
    val deleted: Boolean,
    val updatedAt: String,
)

@Serializable
internal data class SyncOperation(
    val schemaVersion: Int = 1,
    val opId: String,
    val deviceId: String,
    val vaultEpoch: Long,
    val noteId: String,
    val baseRevision: Long,
    val memory: Memory,
)

@Serializable
internal data class SyncPushResult(
    val ok: Boolean,
    val opId: String,
    val noteId: String,
    val vaultEpoch: Long,
    val serverRevision: Long,
    val changeSeq: String,
)

@Serializable
internal data class SyncFailure(
    val ok: Boolean,
    val code: String,
    val opId: String? = null,
    val noteId: String? = null,
    val currentRevision: Long? = null,
    val vaultEpoch: Long? = null,
)

@Serializable
internal data class SyncChange(val seq: String, val noteId: String, val updatedBy: String, val memory: Memory)

@Serializable
internal data class SyncNoteResult(
    val vaultEpoch: Long,
    val noteId: String,
    val updatedBy: String,
    val memory: Memory,
)

@Serializable
internal data class SyncPullResult(
    val vaultEpoch: Long,
    val nextCursor: String,
    val highWatermark: String,
    val hasMore: Boolean,
    val changes: List<SyncChange>,
)

internal class MemoryFailure(val code: ErrorCode) : Exception(code.name)

@OptIn(ExperimentalSerializationApi::class)
internal object MemoryContract {
    private val json = Json { encodeDefaults = true }
    private val pretty = Json(json) {
        prettyPrint = true
        prettyPrintIndent = "  "
    }
    private val header = "# Memory\n\n\u0060\u0060\u0060json\n"
    private val footer = "\n\u0060\u0060\u0060\n"
    private val schema by lazy {
        val text = checkNotNull(javaClass.classLoader?.getResourceAsStream("schemas.json"))
            .bufferedReader(Charsets.UTF_8).use { it.readText() }
        json.parseToJsonElement(text).jsonObject
    }
    private val memorySchema get() = schema.getValue("Memory").jsonObject
    private val factsSchema get() = memorySchema.getValue("properties").jsonObject.getValue("facts").jsonObject

    fun validateFacts(facts: List<Fact>) {
        requireInput(facts.map { it.id }.toSet().size == facts.size)
        requireInput(matches(json.encodeToJsonElement(facts), factsSchema))
    }

    fun markdownFor(facts: List<Fact>): String = header + pretty.encodeToString(facts) + footer

    fun factsFromMarkdown(markdown: String): List<Fact> = decode {
        requireInput(markdown.startsWith(header) && markdown.endsWith(footer))
        val element = json.parseToJsonElement(markdown.removePrefix(header).removeSuffix(footer))
        requireInput(matches(element, factsSchema))
        json.decodeFromJsonElement<List<Fact>>(element).also(::validateFacts)
    }

    fun validate(memory: Memory) {
        val element = json.encodeToJsonElement(memory)
        requireInput(matches(element, memorySchema))
        validateFacts(memory.facts)
    }

    fun encode(memory: Memory): String {
        validate(memory)
        return json.encodeToString(memory)
    }

    fun decodeMemory(text: String): Memory = decode {
        val element = json.parseToJsonElement(text)
        requireInput(matches(element, memorySchema))
        json.decodeFromJsonElement<Memory>(element).also { validateFacts(it.facts) }
    }

    fun encode(operation: SyncOperation): String {
        requireInput(matches(json.encodeToJsonElement(operation), schema.getValue("Sync").jsonObject))
        validateOperation(operation)
        return json.encodeToString(operation)
    }

    fun decodeSync(text: String): SyncOperation = decode {
        val element = json.parseToJsonElement(text)
        requireInput(matches(element, schema.getValue("Sync").jsonObject))
        json.decodeFromJsonElement<SyncOperation>(element).also(::validateOperation)
    }

    fun decodeRestore(text: String): SyncOperation = decodeSync(text).also {
        requireInput(it.baseRevision > 0 && !it.memory.deleted)
    }

    fun decodeNoteResult(text: String): SyncNoteResult = decode {
        val element = json.parseToJsonElement(text)
        requireInput(matches(element, schema.getValue("SyncNoteResult").jsonObject))
        requireInput(validStrings(element))
        json.decodeFromJsonElement<SyncNoteResult>(element).also {
            requireInput(it.noteId == it.memory.id && it.memory.revision > 0)
            validateCanonicalMemory(it.memory)
        }
    }

    fun decodePushResult(text: String): SyncPushResult = decode {
        val element = json.parseToJsonElement(text)
        requireInput(matches(element, schema.getValue("SyncPushResult").jsonObject))
        json.decodeFromJsonElement<SyncPushResult>(element).also { requireInput(cursor(it.changeSeq) > 0) }
    }

    fun decodeSyncFailure(text: String, missingNote: String? = null): SyncFailure = decode {
        val element = json.parseToJsonElement(text)
        requireInput(matches(element, schema.getValue("SyncFailure").jsonObject))
        json.decodeFromJsonElement<SyncFailure>(element).also { failure ->
            val noteFields = failure.opId != null && failure.noteId != null && failure.currentRevision != null
            val noNote = failure.opId == null && failure.noteId == null && failure.currentRevision == null
            requireInput(when (failure.code) {
                "CONFLICT" -> noteFields && failure.vaultEpoch == null
                "STALE" -> if (missingNote != null)
                    failure.opId == null && failure.vaultEpoch == null &&
                        failure.noteId == missingNote && failure.currentRevision == 0L
                else (noNote && failure.vaultEpoch != null) || (noteFields && failure.vaultEpoch == null)
                else -> noNote && failure.vaultEpoch == null
            })
            requireInput(validStrings(element))
        }
    }

    fun decodePullResult(text: String, epoch: Long? = null, after: String = "0", limit: Int = 20): SyncPullResult = decode {
        val element = json.parseToJsonElement(text)
        requireInput(matches(element, schema.getValue("SyncPullResult").jsonObject))
        requireInput(validStrings(element))
        json.decodeFromJsonElement<SyncPullResult>(element).also { page ->
            val next = cursor(page.nextCursor)
            val high = cursor(page.highWatermark)
            var previous = cursor(after)
            requireInput(epoch == null || page.vaultEpoch == epoch)
            requireInput(next in previous..high && page.hasMore == (next < high) && page.changes.size <= limit)
            val noteIds = mutableSetOf<String>()
            for (change in page.changes) {
                val seq = cursor(change.seq)
                requireInput(seq > previous && seq <= next && noteIds.add(change.noteId))
                requireInput(change.memory.revision > 0 && change.noteId == change.memory.id)
                validateCanonicalMemory(change.memory)
                previous = seq
            }
            requireInput(!page.hasMore || (page.changes.isNotEmpty() && previous == next))
        }
    }

    private fun cursor(value: String): Long = value.toLongOrNull() ?: throw MemoryFailure(ErrorCode.INVALID_INPUT)

    private fun validateOperation(operation: SyncOperation) {
        requireInput(operation.noteId == operation.memory.id)
        validateCanonicalMemory(operation.memory)
        requireInput(validStrings(json.encodeToJsonElement(operation)))
    }

    private fun validateCanonicalMemory(memory: Memory) {
        validateFacts(memory.facts)
        requireInput(if (memory.deleted) memory.markdown.isEmpty() && memory.facts.isEmpty()
            else factsFromMarkdown(memory.markdown) == memory.facts)
    }

    private fun validStrings(value: JsonElement): Boolean = when (value) {
        is JsonObject -> value.values.all(::validStrings)
        is JsonArray -> value.all(::validStrings)
        is JsonPrimitive -> !value.isString || value.content.codePoints().allMatch { it != 0 && it !in 0xD800..0xDFFF }
    }

    private inline fun <T> decode(block: () -> T): T = try {
        block()
    } catch (_: IllegalArgumentException) {
        throw MemoryFailure(ErrorCode.INVALID_INPUT)
    }

    private fun requireInput(valid: Boolean) {
        if (!valid) throw MemoryFailure(ErrorCode.INVALID_INPUT)
    }

    // The v1 Memory, Fact, Source and Sync schemas use this subset of JSON Schema.
    private fun matches(value: JsonElement, rule: JsonObject): Boolean {
        val type = rule["type"]?.jsonPrimitive?.content
        val primitive = value as? JsonPrimitive
        rule["const"]?.let { return value == it }
        return when (type) {
            "object" -> {
                if (value !is JsonObject) return false
                val properties = rule.getValue("properties").jsonObject
                val required = rule.getValue("required") as JsonArray
                required.all { it.jsonPrimitive.content in value } &&
                    value.all { (key, field) -> properties[key]?.let { matches(field, it.jsonObject) } == true }
            }
            "array" -> value is JsonArray && value.size <= rule.getValue("maxItems").jsonPrimitive.content.toInt() &&
                value.all { matches(it, rule.getValue("items").jsonObject) }
            "string" -> {
                if (primitive?.isString != true) return false
                val s = primitive.content
                val length = s.codePointCount(0, s.length)
                length >= (rule["minLength"]?.jsonPrimitive?.content?.toInt() ?: 0) &&
                    length <= (rule["maxLength"]?.jsonPrimitive?.content?.toInt() ?: Int.MAX_VALUE) &&
                    (rule["pattern"]?.jsonPrimitive?.content?.let { Regex(it).matches(s) } ?: true) &&
                    ((rule["enum"] as? JsonArray)?.contains(value) ?: true)
            }
            "integer" -> primitive?.isString == false &&
                (primitive.longOrNull?.let {
                    it >= rule.getValue("minimum").jsonPrimitive.content.toLong() &&
                        it <= (rule["maximum"]?.jsonPrimitive?.content?.toLong() ?: Long.MAX_VALUE)
                } ?: false)
            "boolean" -> primitive?.isString == false && primitive.booleanOrNull != null
            else -> error("Unsupported memory schema type")
        }
    }
}
