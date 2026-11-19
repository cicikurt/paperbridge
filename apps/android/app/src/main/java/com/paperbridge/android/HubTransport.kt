package com.paperbridge.android

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.time.Instant
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.atomic.AtomicReference
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLException
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

internal enum class HubIssue {
    INPUT, NETWORK, TLS, TIMEOUT, RATE, AUTH, FORBIDDEN, PROTOCOL, INVALID, EPOCH, REVIEW, STORAGE,
}

internal class HubFailure(
    val issue: HubIssue,
    val retryAt: Long = 0,
    val result: SyncFailure? = null,
) : Exception(issue.name)

@Serializable
private class PairRequest(val code: String, val displayName: String)

@Serializable
internal class PairIdentity(val deviceId: String, val token: String, val tokenExpiresAt: String)

@Serializable
private class DeviceIdentity(val deviceId: String)

internal fun hubOrigin(value: String): String {
    val input = runCatching { URI(value.trim()) }.getOrElse { throw HubFailure(HubIssue.INPUT) }
    val host = input.host?.lowercase(Locale.ROOT)
    if (!input.scheme.equals("https", ignoreCase = true) || host == null ||
        input.rawUserInfo != null || input.rawQuery != null || input.rawFragment != null ||
        input.rawPath !in listOf("", "/") || input.port !in -1..65535 || input.port == 0 ||
        input.rawAuthority.endsWith(":")
    ) throw HubFailure(HubIssue.INPUT)
    val port = if (input.port == -1 || input.port == 443) "" else ":" + input.port
    return "https://" + host + port
}

internal const val HUB_PUSH_BYTES = 1024 * 1024
private const val HTTP_TIMEOUT_MS = 8_000
private const val RESPONSE_TIMEOUT_MS = 12_000L
private const val PULL_LIMIT = 20
private val credential = Regex("[A-Za-z0-9_-]{43}")
private val deviceId = Regex("[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}")

internal interface HubTransport {
    suspend fun pair(origin: String, name: String, code: String): PairIdentity
    suspend fun device(origin: String, token: String, expectedId: String)
    suspend fun push(origin: String, token: String, operation: SyncOperation, payload: String): SyncPushResult
    suspend fun pull(origin: String, token: String, epoch: Long, cursor: String): SyncPullResult
    suspend fun note(origin: String, token: String, epoch: Long, noteId: String): SyncNoteResult =
        throw HubFailure(HubIssue.PROTOCOL)
    suspend fun restore(origin: String, token: String, operation: SyncOperation, payload: String): SyncPushResult =
        throw HubFailure(HubIssue.PROTOCOL)
}

internal class HttpsHubTransport : HubTransport {
    override suspend fun pair(origin: String, name: String, code: String): PairIdentity {
        val trimmed = name.trim()
        if (!credential.matches(code) || trimmed.isEmpty() || trimmed.length > 128 ||
            trimmed.any { it.code < 32 || it.code == 127 }
        ) throw HubFailure(HubIssue.INPUT)
        val body = Json.encodeToString(PairRequest(code, trimmed))
        if (body.toByteArray().size > 1024) throw HubFailure(HubIssue.INPUT)
        val raw = request(origin, "/v1/pair", body = body, expectedStatus = 201)
        return checked {
            Json.decodeFromString<PairIdentity>(raw).also {
                val expires = Instant.parse(it.tokenExpiresAt)
                if (!deviceId.matches(it.deviceId) || !credential.matches(it.token) || expires <= Instant.now() ||
                    !Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z").matches(it.tokenExpiresAt)
                ) throw HubFailure(HubIssue.PROTOCOL)
            }
        }
    }

    override suspend fun device(origin: String, token: String, expectedId: String) {
        val raw = request(origin, "/v1/device", token)
        if (checked { Json.decodeFromString<DeviceIdentity>(raw) }.deviceId != expectedId) {
            throw HubFailure(HubIssue.PROTOCOL)
        }
    }

    override suspend fun push(
        origin: String, token: String, operation: SyncOperation, payload: String,
    ): SyncPushResult = write(origin, token, operation, payload, "push")

    override suspend fun restore(
        origin: String, token: String, operation: SyncOperation, payload: String,
    ): SyncPushResult {
        if (checked { MemoryContract.decodeRestore(payload) } != operation)
            throw HubFailure(HubIssue.INVALID)
        return write(origin, token, operation, payload, "restore")
    }

    private suspend fun write(
        origin: String, token: String, operation: SyncOperation, payload: String, kind: String,
    ): SyncPushResult {
        if (payload.toByteArray().size > HUB_PUSH_BYTES) throw HubFailure(HubIssue.INVALID)
        val raw = request(origin, "/v1/sync/$kind", token, payload, sync = true)
        return checked { MemoryContract.decodePushResult(raw) }.also {
            if (!it.ok || it.opId != operation.opId || it.noteId != operation.noteId ||
                it.vaultEpoch != operation.vaultEpoch || it.serverRevision != operation.baseRevision + 1
            ) throw HubFailure(HubIssue.PROTOCOL)
        }
    }

    override suspend fun note(origin: String, token: String, epoch: Long, noteId: String): SyncNoteResult {
        val encoded = URLEncoder.encode(noteId, "UTF-8")
        val raw = request(origin, "/v1/sync/note?vaultEpoch=$epoch&noteId=$encoded", token,
            maxBytes = 2 * HUB_PUSH_BYTES, sync = true, noteId = noteId)
        return checked { MemoryContract.decodeNoteResult(raw) }.also {
            if (it.noteId != noteId || it.vaultEpoch != epoch) throw HubFailure(HubIssue.PROTOCOL)
        }
    }

    override suspend fun pull(origin: String, token: String, epoch: Long, cursor: String): SyncPullResult {
        check(cursor.toLongOrNull()?.let { it >= 0 && it.toString() == cursor } == true)
        val raw = request(origin, "/v1/sync/pull?vaultEpoch=$epoch&after=$cursor&limit=$PULL_LIMIT",
            token, maxBytes = 24 * HUB_PUSH_BYTES, sync = true)
        return checked { MemoryContract.decodePullResult(raw, epoch, cursor, PULL_LIMIT) }
    }

    private suspend fun request(
        origin: String,
        path: String,
        token: String? = null,
        body: String? = null,
        expectedStatus: Int = 200,
        maxBytes: Int = 8192,
        sync: Boolean = false,
        noteId: String? = null,
    ): String {
        val url = URI(hubOrigin(origin) + path).toURL()
        if (token != null && !credential.matches(token)) throw HubFailure(HubIssue.AUTH)
        return withTimeoutOrNull(RESPONSE_TIMEOUT_MS) {
            suspendCancellableCoroutine { continuation ->
                val active = AtomicReference<HttpsURLConnection>()
                continuation.invokeOnCancellation {
                    active.getAndSet(null)?.let { connection ->
                        Dispatchers.IO.dispatch(EmptyCoroutineContext) { connection.disconnect() }
                    }
                }
                Dispatchers.IO.dispatch(EmptyCoroutineContext) {
                    try {
                        val conn = url.openConnection() as HttpsURLConnection
                        active.set(conn)
                        if (!continuation.isActive) return@dispatch
                        conn.instanceFollowRedirects = false
                        conn.useCaches = false
                        conn.connectTimeout = HTTP_TIMEOUT_MS
                        conn.readTimeout = HTTP_TIMEOUT_MS
                        conn.requestMethod = if (body == null) "GET" else "POST"
                        conn.setRequestProperty("Accept", "application/json")
                        token?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
                        if (body != null) {
                            val bytes = body.toByteArray()
                            conn.setRequestProperty("Content-Type", "application/json")
                            conn.doOutput = true
                            conn.setFixedLengthStreamingMode(bytes.size)
                            conn.outputStream.use { it.write(bytes) }
                        }
                        val status = conn.responseCode
                        when {
                            status == 401 -> throw HubFailure(HubIssue.AUTH)
                            status == 403 -> throw HubFailure(HubIssue.FORBIDDEN)
                            status == 429 -> throw HubFailure(HubIssue.RATE, retryTime(conn.getHeaderField("Retry-After")))
                            status in 500..599 -> throw HubFailure(HubIssue.NETWORK)
                            status in listOf(400, 413, 415) -> throw HubFailure(HubIssue.INVALID)
                            (status == 409 && sync) || (status == 404 && noteId != null) -> {
                                val failure = checked {
                                    MemoryContract.decodeSyncFailure(conn.errorStream?.use { readUtf8(it, maxBytes) }
                                        ?: throw HubFailure(HubIssue.PROTOCOL), noteId.takeIf { status == 404 })
                                }
                                val issue = when {
                                    failure.code == "STALE" && failure.vaultEpoch != null -> HubIssue.EPOCH
                                    failure.code in listOf("STALE", "CONFLICT") -> HubIssue.REVIEW
                                    else -> HubIssue.PROTOCOL
                                }
                                throw HubFailure(issue, result = failure)
                            }
                            status != expectedStatus -> throw HubFailure(HubIssue.PROTOCOL)
                        }
                        val result = conn.inputStream.use { readUtf8(it, maxBytes) }
                        continuation.resume(result)
                    } catch (error: Exception) {
                        val safe = when (error) {
                            is HubFailure -> error
                            is CharacterCodingException -> HubFailure(HubIssue.PROTOCOL)
                            is SocketTimeoutException -> HubFailure(HubIssue.TIMEOUT)
                            is SSLException -> HubFailure(HubIssue.TLS)
                            is IOException -> HubFailure(HubIssue.NETWORK)
                            else -> HubFailure(HubIssue.PROTOCOL)
                        }
                        continuation.resumeWithException(safe)
                    } finally {
                        active.getAndSet(null)?.disconnect()
                    }
                }
            }
        } ?: throw HubFailure(HubIssue.TIMEOUT)
    }

    private fun readUtf8(input: java.io.InputStream, maxBytes: Int): String {
        val output = ByteArrayOutputStream()
        val chunk = ByteArray(8192)
        while (true) {
            val count = input.read(chunk)
            if (count < 0) break
            if (count > maxBytes - output.size()) throw HubFailure(HubIssue.PROTOCOL)
            output.write(chunk, 0, count)
        }
        return Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(output.toByteArray())).toString()
    }

    private inline fun <T> checked(block: () -> T): T = try {
        block()
    } catch (failure: HubFailure) {
        throw failure
    } catch (_: Exception) {
        throw HubFailure(HubIssue.PROTOCOL)
    }
}

internal fun retryTime(value: String?, now: Long = System.currentTimeMillis()): Long {
    if (value == null) return 0
    if (value.matches(Regex("[0-9]+"))) {
        val seconds = value.toLongOrNull() ?: return Long.MAX_VALUE
        return if (seconds > (Long.MAX_VALUE - now) / 1000) Long.MAX_VALUE else now + seconds * 1000
    }
    return runCatching { ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli() }
        .getOrDefault(0)
}
