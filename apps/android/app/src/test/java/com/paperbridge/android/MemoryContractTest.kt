package com.paperbridge.android

import java.time.LocalDate
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertThrows
import org.junit.Test

class MemoryContractTest {
    private val sample = checkNotNull(javaClass.classLoader?.getResourceAsStream("android-memory.json"))
        .bufferedReader(Charsets.UTF_8).use { Json.parseToJsonElement(it.readText()).jsonObject }
    private val sharedMemory = sample.getValue("memory").jsonObject

    @Test
    fun validatesTheSharedNoteAndRestoreFixtures() {
        val sample = checkNotNull(javaClass.classLoader?.getResourceAsStream("sync-resolution.json"))
            .bufferedReader(Charsets.UTF_8).use { Json.parseToJsonElement(it.readText()).jsonObject }
        val note = sample.getValue("note").jsonObject
        val decoded = MemoryContract.decodeNoteResult(note.toString())
        assertEquals(listOf("00123", "虚构学院 🎓"), decoded.memory.facts.map { it.value })
        val tombstone = MemoryContract.decodeNoteResult(sample.getValue("tombstone").toString())
        assertTrue(tombstone.memory.deleted)
        assertEquals("", tombstone.memory.markdown)
        assertEquals(emptyList<Fact>(), tombstone.memory.facts)
        val restore = sample.getValue("restore").jsonObject
        val operation = MemoryContract.decodeRestore(restore.toString())
        assertEquals(tombstone.memory.revision, operation.baseRevision)
        assertEquals(restore, Json.parseToJsonElement(MemoryContract.encode(operation)))
        assertInvalid { MemoryContract.decodeRestore(JsonObject(restore + ("baseRevision" to JsonPrimitive(0))).toString()) }
        for ((key, value) in listOf(
            "extra" to JsonPrimitive(true), "noteId" to JsonPrimitive("mismatch"),
            "updatedBy" to JsonPrimitive("\u0000"), "vaultEpoch" to JsonPrimitive("0"),
            "vaultEpoch" to JsonPrimitive(9007199254740992L),
        )) assertInvalid { MemoryContract.decodeNoteResult(JsonObject(note + (key to value)).toString()) }
    }

    @Test
    fun syncUsesTheSharedVersionAndCursorFixtures() {
        val fixture = checkNotNull(javaClass.classLoader?.getResourceAsStream("sync.json"))
            .bufferedReader(Charsets.UTF_8).use { Json.parseToJsonElement(it.readText()).jsonObject }
        val operationJson = fixture.getValue("operation")
        val operation = MemoryContract.decodeSync(operationJson.toString())
        assertEquals(7L, operation.memory.revision)
        assertEquals(0L, operation.baseRevision)
        assertEquals(operationJson, Json.parseToJsonElement(MemoryContract.encode(operation)))
        assertEquals(1L, MemoryContract.decodePushResult(fixture.getValue("push").toString()).serverRevision)
        val page = MemoryContract.decodePullResult(fixture.getValue("pull").toString())
        assertEquals("9007199254740993", page.nextCursor)
        assertEquals("00123", page.changes.first().memory.facts.first().value)
        assertEquals("虚构学院 🎓", page.changes.first().memory.facts[1].value)
        assertInvalid { MemoryContract.encode(operation.copy(baseRevision = 9007199254740992L)) }
        assertInvalid { MemoryContract.encode(operation.copy(noteId = "wrong")) }
        assertInvalid { MemoryContract.encode(operation.copy(memory = operation.memory.copy(markdown = "wrong"))) }
        val pull = fixture.getValue("pull").jsonObject
        assertInvalid { MemoryContract.decodePullResult(pull.toString(), epoch = 1) }
        assertInvalid { MemoryContract.decodePullResult(pull.toString(), after = page.nextCursor) }
        assertInvalid { MemoryContract.decodePullResult(JsonObject(pull + ("highWatermark" to
            JsonPrimitive("9223372036854775808"))).toString()) }
        assertInvalid { MemoryContract.decodePullResult(JsonObject(pull + ("changes" to JsonArray(emptyList()))).toString()) }
        val change = pull.getValue("changes").jsonArray.single().jsonObject
        val invalid = JsonObject(change + ("noteId" to JsonPrimitive("wrong")))
        assertInvalid { MemoryContract.decodePullResult(JsonObject(pull + ("changes" to JsonArray(listOf(invalid)))).toString()) }
    }

    @Test
    fun distinguishesAuthenticationErrorsFromSyncFailuresAndChecksTheirFields() {
        assertEquals(8L, MemoryContract.decodeSyncFailure("""{"ok":false,"code":"STALE","vaultEpoch":8}""").vaultEpoch)
        val conflict = """{"ok":false,"code":"CONFLICT","opId":"test-op","noteId":"test-note","currentRevision":7}"""
        assertEquals("test-note", MemoryContract.decodeSyncFailure(conflict).noteId)
        assertInvalid { MemoryContract.decodeSyncFailure("""{"error":"Invalid credentials"}""") }
        assertInvalid { MemoryContract.decodeSyncFailure("""{"ok":false,"code":"STALE"}""") }
        assertInvalid { MemoryContract.decodeSyncFailure(conflict.replace("false", "true")) }
        assertInvalid { MemoryContract.decodeSyncFailure(conflict.replace("7", "9007199254740992")) }
    }

    @Test
    fun validatesHttpsOriginAndPreservesServerRetryDeadline() {
        assertEquals("https://localhost:19447", hubOrigin("HTTPS://LOCALHOST:19447/"))
        assertEquals("https://[::1]", hubOrigin("https://[::1]:443"))
        for (bad in listOf("http://localhost", "https://user@localhost", "https://localhost/extra",
            "https://localhost?#", "https://localhost:65536", "https://localhost:", "https://localhost/../")) {
            assertEquals(HubIssue.INPUT, assertThrows(HubFailure::class.java) { hubOrigin(bad) }.issue)
        }
        assertEquals(15_000L, retryTime("5", 10_000L))
        assertEquals(1_000L, retryTime("Thu, 1 Jan 1970 00:00:01 GMT", 0L))
        assertEquals(0L, retryTime("invalid", 10_000L))
    }
    @Test
    fun preservesSharedFieldsAndWebMarkdownExactly() {
        val memory = MemoryContract.decodeMemory(sharedMemory.toString())
        assertEquals("00123", memory.facts[0].value)
        assertEquals("虚构学院 🎓", memory.facts[1].value)
        assertEquals(memory.markdown, MemoryContract.markdownFor(memory.facts))
        assertEquals(memory.facts, MemoryContract.factsFromMarkdown(memory.markdown))
        assertEquals(sharedMemory, Json.parseToJsonElement(MemoryContract.encode(memory)))

        val payload = JsonObject(sample.getValue("operation").jsonObject + ("memory" to sharedMemory))
        val operation = MemoryContract.decodeSync(payload.toString())
        assertEquals(payload, Json.parseToJsonElement(MemoryContract.encode(operation)))
    }

    @Test
    fun rejectsMalformedStructuresAndInvalidRepositoryInputs() {
        val firstFact = sharedMemory.getValue("facts").jsonArray.first().jsonObject
        for (patch in sample.getValue("invalidFactFields").jsonArray) {
            val invalidFacts = JsonArray(listOf(JsonObject(firstFact + patch.jsonObject)))
            val invalid = JsonObject(sharedMemory + ("facts" to invalidFacts))
            assertInvalid { MemoryContract.decodeMemory(invalid.toString()) }
        }
        val valid = MemoryContract.decodeMemory(sharedMemory.toString())
        assertInvalid { MemoryContract.validateFacts(listOf(valid.facts.first(), valid.facts.first())) }
        assertInvalid {
            MemoryContract.factsFromMarkdown(sample.getValue("corruptMarkdown").jsonPrimitive.content)
        }
    }

    @Test
    fun flagsOnlyEligibleConflictingFactsWithoutChangingTheirStoredFlags() {
        val first = MemoryContract.decodeMemory(sharedMemory.toString()).facts.first()
        val later = first.copy(id = "later", value = "00456")
        val today = LocalDate.parse("2026-11-17")
        val ineligible = listOf(
            later.copy(subject = Subject.other),
            later.copy(subject = Subject.example),
            later.copy(confirmed = false),
            later.copy(sensitive = true),
            later.copy(context = "per-case"),
            later.copy(validUntil = "2026-11-16"),
            later.copy(validUntil = "2026-02-30"),
            later.copy(source = later.source.copy(available = false)),
            later.copy(source = later.source.copy(label = "")),
        )
        assertEquals(emptySet<Fact>(), detectedConflicts(listOf(first, first.copy(value = " 00123 ")) + ineligible, today))
        assertEquals(setOf(first, later), detectedConflicts(listOf(first, later), today))
        assertEquals(setOf(first.copy(conflict = true)), detectedConflicts(listOf(first.copy(conflict = true)), today))
        assertFalse(first.conflict)
    }

    private fun assertInvalid(action: () -> Unit) {
        val error = assertThrows(MemoryFailure::class.java) { action() }
        assertEquals(ErrorCode.INVALID_INPUT, error.code)
    }
}
