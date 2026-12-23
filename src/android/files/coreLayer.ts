import type { AndroidProjectFile } from './types';

export const CORE_LAYER_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/java/com/natbeam/app/NatBeamApp.kt',
    category: 'core',
    summary: 'Application entrypoint: purges stale cacheDir temp files on startup and creates low-importance transfer channel',
    content: `package com.natbeam.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import com.natbeam.app.service.TransferForegroundService
import com.natbeam.app.storage.TempTransferStorage

class NatBeamApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Delete any incomplete temporary files left over from prior kills or crashes.
        TempTransferStorage(this).cleanupStaleFiles()
        createNotificationChannel()
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            TransferForegroundService.CHANNEL_ID,
            getString(R.string.transfer_channel_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.transfer_channel_desc)
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/model/NatBeamModels.kt',
    category: 'core',
    summary: 'Immutable protocol models, peer admission states, transfer progress w/ saved URI, trackers, and UI state',
    content: `package com.natbeam.app.model

import com.natbeam.app.BuildConfig

enum class PeerAdmission { PENDING, APPROVED }

enum class TransportKind { WEBRTC, DIRECT_LAN, WIFI_DIRECT }

enum class TransferDirection { SEND, RECEIVE }

enum class TransferStatus {
    STARTING,
    OFFERED,
    ACTIVE,
    PAUSED,
    VERIFYING,
    SAVED,
    VERIFIED,
    VERIFIED_GCM,
    FAILED,
    HASH_MISMATCH,
    CANCELLED
}

enum class TrackerStatus { READY, CONNECTING, CONNECTED, CLOSED, ERROR, TIMEOUT }

data class PeerState(
    val id: String,
    val instanceId: String = "",
    val name: String = "Remote device",
    val deviceType: String = "desktop",
    val os: String = "",
    val browser: String = "",
    val transport: TransportKind = TransportKind.WEBRTC,
    val candidateType: String = "direct",
    val remoteIp: String? = null,
    val remotePort: Int? = null,
    val protocol: String? = null,
    val rttMs: Int? = null,
    val verified: Boolean = false,
    val admission: PeerAdmission = PeerAdmission.PENDING,
    val remoteIsHost: Boolean = false
)

data class TransferState(
    val id: String,
    val peerId: String,
    val name: String,
    val size: Long,
    val mime: String,
    val direction: TransferDirection,
    val transferredBytes: Long = 0L,
    val progressPct: Int = 0,
    val speedBps: Long = 0L,
    val etaSeconds: Long? = null,
    val status: TransferStatus = TransferStatus.STARTING,
    val detail: String = "",
    val savedUri: String? = null,
    val canPauseResume: Boolean = false,
    val canCancel: Boolean = true,
    val canAccept: Boolean = false,
    val canReject: Boolean = false,
    val updatedAt: Long = System.currentTimeMillis()
)

data class SharedNoteState(
    val id: String,
    val senderName: String,
    val isSelf: Boolean,
    val text: String,
    val sentAt: Long
)

data class TrackerState(
    val url: String,
    val status: TrackerStatus = TrackerStatus.READY,
    val latencyMs: Long? = null,
    val isCustom: Boolean = false
)

data class TurnSettings(
    val enabled: Boolean = false,
    val url: String = "",
    val username: String = "",
    val credential: String = ""
)

data class AppSettings(
    val webBaseUrl: String = BuildConfig.DEFAULT_WEB_BASE_URL,
    val deviceName: String = "Android Phone",
    val customTrackers: List<String> = emptyList(),
    val turn: TurnSettings = TurnSettings(),
    val autoAccept: Boolean = false,
    val wifiDirectEnabled: Boolean = false
)

data class QueuedShareFile(
    val uriString: String,
    val name: String,
    val size: Long
)

data class WifiDirectPeerState(
    val name: String,
    val address: String
)

data class NatBeamUiState(
    val roomCode: String = "",
    val sasWords: String = "—",
    val isHost: Boolean = true,
    val isOffline: Boolean = false,
    val blockedReason: String = "",
    val peers: List<PeerState> = emptyList(),
    val wifiDirectPeers: List<WifiDirectPeerState> = emptyList(),
    val transfers: List<TransferState> = emptyList(),
    val notes: List<SharedNoteState> = emptyList(),
    val trackers: List<TrackerState> = emptyList(),
    val queuedShares: List<QueuedShareFile> = emptyList(),
    val feedUpdatedAt: Long = 0L,
    val directSignalOut: String = "",
    val directSignalStatus: String = "",
    val noticeTitle: String = "",
    val noticeMessage: String = "",
    val noticeIsError: Boolean = false,
    val settings: AppSettings = AppSettings()
)
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/crypto/NatBeamCrypto.kt',
    category: 'core',
    summary: 'ThreadLocal AES-256-GCM cipher, _wt envelope encrypt/decrypt, SHA-1 info_hash, SAS words, constant-time SHA-256 compare',
    content: `package com.natbeam.app.crypto

import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

object NatBeamCrypto {
    private val secureRandom = SecureRandom()
    private val urlEncoder = Base64.getUrlEncoder().withoutPadding()

    private val gcmCipher = ThreadLocal.withInitial { Cipher.getInstance("AES/GCM/NoPadding") }

    val SAS_WORDS = listOf(
        "amber", "anchor", "arch", "atlas", "badge", "beacon", "birch", "bridge",
        "canyon", "cedar", "cinder", "cobalt", "comet", "compass", "copper", "coral",
        "crane", "crest", "drift", "ember", "falcon", "fjord", "flint", "frost",
        "glacier", "granite", "harbor", "hawk", "horizon", "ivory", "juniper", "keel",
        "lantern", "larch", "ledge", "lichen", "linden", "maple", "marble", "meadow",
        "mesa", "north", "oak", "ochre", "orbit", "osprey", "pebble", "pine",
        "plume", "prism", "quartz", "raven", "ridge", "river", "sable", "sage",
        "signal", "slate", "sparrow", "spire", "spruce", "stone", "summit", "timber"
    )

    fun generateRoomKeyBytes(): ByteArray = ByteArray(32).also { secureRandom.nextBytes(it) }

    fun randomIv(): ByteArray = ByteArray(12).also { secureRandom.nextBytes(it) }

    fun randomBytes(length: Int): ByteArray = ByteArray(length).also { secureRandom.nextBytes(it) }

    fun encodeBase64Url(bytes: ByteArray): String = urlEncoder.encodeToString(bytes)

    fun decodeBase64Url(encoded: String): ByteArray {
        val normalized = encoded.trim().replace('-', '+').replace('_', '/')
        val padded = when (normalized.length % 4) {
            2 -> "\$normalized=="
            3 -> "\$normalized="
            else -> normalized
        }
        return Base64.getDecoder().decode(padded)
    }

    fun encryptAesGcm(keyBytes: ByteArray, iv: ByteArray, plaintext: ByteArray): ByteArray {
        require(keyBytes.size == 32) { "AES-256 key must be 32 bytes" }
        require(iv.size == 12) { "GCM IV must be 12 bytes" }
        val cipher = gcmCipher.get()!!
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
        return cipher.doFinal(plaintext)
    }

    fun decryptAesGcm(keyBytes: ByteArray, iv: ByteArray, ctWithTag: ByteArray): ByteArray {
        require(keyBytes.size == 32) { "AES-256 key must be 32 bytes" }
        require(iv.size == 12) { "GCM IV must be 12 bytes" }
        require(ctWithTag.size >= 16) { "Ciphertext too short for 16-byte GCM tag" }
        val cipher = gcmCipher.get()!!
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
        return cipher.doFinal(ctWithTag)
    }

    /** Encodes control message strictly as {"_wt":{"iv":"<b64u>","ct":"<b64u>"}} for web compatibility. */
    fun encryptControlEnvelope(keyBytes: ByteArray, payload: JSONObject): String {
        val iv = randomIv()
        val ct = encryptAesGcm(keyBytes, iv, payload.toString().toByteArray(Charsets.UTF_8))
        val inner = JSONObject()
            .put("iv", encodeBase64Url(iv))
            .put("ct", encodeBase64Url(ct))
        return JSONObject().put("_wt", inner).toString()
    }

    fun decryptControlEnvelope(keyBytes: ByteArray, rawJson: String): JSONObject? {
        val outer = runCatching { JSONObject(rawJson) }.getOrNull() ?: return null
        val wt = outer.optJSONObject("_wt") ?: return null
        val ivB64 = wt.optString("iv", "")
        val ctB64 = wt.optString("ct", "")
        if (ivB64.isEmpty() || ctB64.isEmpty()) return null
        val plain = decryptAesGcm(keyBytes, decodeBase64Url(ivB64), decodeBase64Url(ctB64))
        return JSONObject(String(plain, Charsets.UTF_8))
    }

    fun deriveInfoHash(roomCode: String): ByteArray {
        val input = "natbeam-wt-discovery-v1:\${roomCode.trim().uppercase()}".toByteArray(Charsets.UTF_8)
        return MessageDigest.getInstance("SHA-1").digest(input).copyOf(20)
    }

    fun deriveLanServiceTag(roomCode: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("natbeam-lan-tag-v1:\${roomCode.trim().uppercase()}".toByteArray(Charsets.UTF_8))
        return digest.take(6).joinToString("") { "%02x".format(it) }
    }

    fun toLatin1String(bytes: ByteArray): String = String(bytes, Charsets.ISO_8859_1)

    fun computeSasWords(roomCode: String, keyB64u: String): List<String> {
        val input = "NATBeam-SAS-v1:\${roomCode.trim().uppercase()}:\$keyB64u".toByteArray(Charsets.UTF_8)
        val digest = MessageDigest.getInstance("SHA-256").digest(input)
        return (0 until 4).map { idx -> SAS_WORDS[(digest[idx].toInt() and 0xFF) % SAS_WORDS.size] }
    }

    fun sha256Hex(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).toHex()

    fun constantTimeEqualsHex(a: String, b: String): Boolean =
        MessageDigest.isEqual(
            a.trim().lowercase().toByteArray(Charsets.UTF_8),
            b.trim().lowercase().toByteArray(Charsets.UTF_8)
        )

    fun newSha256(): MessageDigest = MessageDigest.getInstance("SHA-256")

    fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/protocol/NatBeamProtocol.kt',
    category: 'core',
    summary: 'Room codes, binary chunk framing, adaptive 192KB/64KB chunks, NB1/NB2 deflate codec, tie-breaker, admission gate, tracker helpers',
    content: `package com.natbeam.app.protocol

import com.natbeam.app.BuildConfig
import com.natbeam.app.crypto.NatBeamCrypto
import com.natbeam.app.model.TransportKind
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URI
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.SecureRandom
import java.util.zip.Deflater
import java.util.zip.Inflater

object NatBeamProtocol {
    const val ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    const val PEER_ID_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    const val DATA_CHANNEL_LABEL = "natbeam-wt"
    const val DEFAULT_WEB_BASE_URL = BuildConfig.DEFAULT_WEB_BASE_URL
    const val MAX_ACTIVE_TRACKERS = 5
    const val FEED_TTL_MS = 6L * 3600L * 1000L
    const val UI_THROTTLE_MS = 120L
    const val NOTIF_THROTTLE_MS = 500L
    const val BUFFER_LOW_BYTES = 2L * 1024L * 1024L
    const val BUFFER_HIGH_BYTES = 8L * 1024L * 1024L
    const val ENCRYPT_PIPELINE_DEPTH = 4
    const val LAN_CHUNK_BYTES = 256 * 1024
    const val WIFI_DIRECT_PORT = 45455
    const val DEFAULT_FALLBACK_CHUNK_BYTES = 64 * 1024 - 256 // 65280 — matches browser computeChunkSize(65536)

    val DEFAULT_TRACKERS = listOf(
        "wss://tracker.openwebtorrent.com",
        "wss://tracker.webtorrent.dev",
        "wss://tracker.novage.com.ua"
    )

    val DEFAULT_STUN_SERVERS = listOf(
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302",
        "stun:stun.cloudflare.com:3478"
    )

    private val random = SecureRandom()
    private val PRE_ADMISSION_KINDS = setOf("hello")

    fun generateRoomCode(): String = buildString(9) {
        repeat(8) { idx ->
            append(ROOM_ALPHABET[random.nextInt(ROOM_ALPHABET.length)])
            if (idx == 3) append('-')
        }
    }

    fun normalizeRoomCode(raw: String): String {
        val cleaned = raw.trim().uppercase().replace(Regex("[^A-Z0-9]"), "")
        return if (cleaned.length == 8) "\${cleaned.substring(0, 4)}-\${cleaned.substring(4)}"
        else raw.trim().uppercase()
    }

    fun isValidRoomCode(code: String): Boolean {
        val upper = code.trim().uppercase()
        if (upper.length != 9 || upper[4] != '-') return false
        return upper.filter { it != '-' }.all { it in ROOM_ALPHABET }
    }

    fun isValidSha256Hex(value: String): Boolean =
        Regex("^[a-fA-F0-9]{64}$").matches(value)

    fun generatePeerId(): String = "-NB0001-" + buildString(12) {
        repeat(12) { append(PEER_ID_CHARS[random.nextInt(PEER_ID_CHARS.length)]) }
    }

    fun normalizeWebBaseUrl(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return DEFAULT_WEB_BASE_URL
        return runCatching {
            val withScheme = if (trimmed.startsWith("http://", true) || trimmed.startsWith("https://", true)) {
                trimmed
            } else "https://\$trimmed"
            val uri = URI(withScheme)
            val path = if (uri.rawPath.isNullOrEmpty() || uri.rawPath == "/") "/" else {
                if (uri.rawPath.endsWith("/")) uri.rawPath else "\${uri.rawPath}/"
            }
            val port = if (uri.port > 0) ":\${uri.port}" else ""
            "\${uri.scheme}://\${uri.host}\$port\$path"
        }.getOrDefault(DEFAULT_WEB_BASE_URL)
    }

    fun buildInviteUrl(baseUrl: String, roomCode: String, keyB64u: String, hostKeyParam: String): String {
        val cleanBase = normalizeWebBaseUrl(baseUrl)
        return "\${cleanBase}?room=\${normalizeRoomCode(roomCode)}#k=\$keyB64u&h=\$hostKeyParam"
    }

    data class ParsedInvite(val room: String, val key: String?, val hostKey: String?)

    fun parseInviteInput(raw: String): ParsedInvite? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.contains("?room=") || trimmed.startsWith("http", ignoreCase = true)) {
            val uri = runCatching { URI(trimmed) }.getOrNull() ?: return null
            val queryParams = uri.rawQuery.orEmpty().split("&").mapNotNull { part ->
                val eq = part.indexOf('=')
                if (eq > 0) part.substring(0, eq) to part.substring(eq + 1) else null
            }.toMap()
            val fragmentParams = uri.rawFragment.orEmpty().split("&").mapNotNull { part ->
                val eq = part.indexOf('=')
                if (eq > 0) part.substring(0, eq) to part.substring(eq + 1) else null
            }.toMap()
            val room = queryParams["room"]?.takeIf { it.isNotBlank() } ?: return null
            return ParsedInvite(normalizeRoomCode(room), fragmentParams["k"]?.takeIf { it.isNotBlank() }, fragmentParams["h"]?.takeIf { it.isNotBlank() })
        }
        val normalized = normalizeRoomCode(trimmed)
        return if (Regex("^[A-Z0-9-]{4,16}$").matches(normalized)) ParsedInvite(normalized, null, null) else null
    }

    fun computeChunkSize(maxMessageSize: Int): Int {
        val ms = if (maxMessageSize > 0) maxMessageSize else 65536
        return if (ms >= 256 * 1024) minOf(192 * 1024, ms - 512)
        else maxOf(8 * 1024, minOf(64 * 1024 - 256, ms - 256))
    }

    fun computeTotalChunks(size: Long, chunkSize: Int): Long {
        if (size <= 0L || chunkSize <= 0) return 0L
        return (size + chunkSize.toLong() - 1L) / chunkSize.toLong()
    }

    /**
     * Resolves exact sender chunk size when a peer omits chunkSize in file:offer.
     * Prefers explicit offeredChunkSize; otherwise checks browser standard sizes against totalChunks,
     * falling back to DEFAULT_FALLBACK_CHUNK_BYTES (65280).
     */
    fun inferChunkSize(offeredChunkSize: Int, size: Long, totalChunks: Long): Int {
        if (offeredChunkSize > 0) return offeredChunkSize
        if (size > 0L && totalChunks > 0L) {
            val candidates = listOf(192 * 1024, DEFAULT_FALLBACK_CHUNK_BYTES, 64 * 1024, 32 * 1024, 16 * 1024)
            for (c in candidates) {
                if (computeTotalChunks(size, c) == totalChunks) return c
            }
        }
        return DEFAULT_FALLBACK_CHUNK_BYTES
    }

    fun computeResumeOffset(receivedBytes: Long, chunkSize: Int): Long {
        if (receivedBytes <= 0L || chunkSize <= 0) return 0L
        return (receivedBytes / chunkSize) * chunkSize
    }

    fun packChunk(id: String, index: Long, iv: ByteArray, ctWithTag: ByteArray): ByteArray {
        val idBytes = id.toByteArray(Charsets.UTF_8)
        require(idBytes.size in 1..255) { "Transfer ID must be 1..255 bytes" }
        require(iv.size == 12) { "IV must be 12 bytes" }
        val buffer = ByteBuffer.allocate(1 + idBytes.size + 4 + 12 + ctWithTag.size)
            .order(ByteOrder.BIG_ENDIAN)
        buffer.put(idBytes.size.toByte())
        buffer.put(idBytes)
        buffer.putInt(index.toInt())
        buffer.put(iv)
        buffer.put(ctWithTag)
        return buffer.array()
    }

    data class UnpackedChunk(val id: String, val index: Long, val iv: ByteArray, val ct: ByteArray)

    fun unpackChunk(packet: ByteArray): UnpackedChunk {
        require(packet.size >= 1 + 1 + 4 + 12 + 16) { "Chunk frame too short" }
        val idLen = packet[0].toInt() and 0xFF
        require(idLen > 0 && packet.size >= 1 + idLen + 4 + 12 + 16) { "Malformed chunk header" }
        val id = String(packet, 1, idLen, Charsets.UTF_8)
        val idx = ByteBuffer.wrap(packet, 1 + idLen, 4)
            .order(ByteOrder.BIG_ENDIAN)
            .int.toLong() and 0xFFFFFFFFL
        val iv = packet.copyOfRange(1 + idLen + 4, 1 + idLen + 16)
        val ct = packet.copyOfRange(1 + idLen + 16, packet.size)
        return UnpackedChunk(id, idx, iv, ct)
    }

    /** Packs unencrypted chunk payload for DirectLanTransport (outer TCP frame applies AES-256-GCM once). */
    fun packPlainLanChunk(id: String, index: Long, plainData: ByteArray): ByteArray {
        val idBytes = id.toByteArray(Charsets.UTF_8)
        val buffer = ByteBuffer.allocate(1 + idBytes.size + 4 + plainData.size)
            .order(ByteOrder.BIG_ENDIAN)
        buffer.put(idBytes.size.toByte())
        buffer.put(idBytes)
        buffer.putInt(index.toInt())
        buffer.put(plainData)
        return buffer.array()
    }

    data class UnpackedPlainLanChunk(val id: String, val index: Long, val data: ByteArray)

    fun unpackPlainLanChunk(packet: ByteArray): UnpackedPlainLanChunk {
        val idLen = packet[0].toInt() and 0xFF
        val id = String(packet, 1, idLen, Charsets.UTF_8)
        val idx = ByteBuffer.wrap(packet, 1 + idLen, 4)
            .order(ByteOrder.BIG_ENDIAN)
            .int.toLong() and 0xFFFFFFFFL
        val data = packet.copyOfRange(1 + idLen + 4, packet.size)
        return UnpackedPlainLanChunk(id, idx, data)
    }

    fun encodeDirectSignal(kind: String, sdp: String, forceRaw: Boolean = false): String {
        val raw = JSONObject().put("s", sdp).toString().toByteArray(Charsets.UTF_8)
        if (forceRaw) return "\$kind:r:\${NatBeamCrypto.encodeBase64Url(raw)}"
        return runCatching {
            val deflater = Deflater(Deflater.BEST_COMPRESSION, true)
            deflater.setInput(raw)
            deflater.finish()
            val out = ByteArrayOutputStream()
            val buf = ByteArray(1024)
            while (!deflater.finished()) {
                val n = deflater.deflate(buf)
                out.write(buf, 0, n)
            }
            deflater.end()
            "\$kind:z:\${NatBeamCrypto.encodeBase64Url(out.toByteArray())}"
        }.getOrElse {
            "\$kind:r:\${NatBeamCrypto.encodeBase64Url(raw)}"
        }
    }

    fun decodeDirectSignal(token: String): Pair<String, String>? {
        val match = Regex("^(NB1|NB2):(z|r):([A-Za-z0-9_-]+)$").matchEntire(token.trim()) ?: return null
        val (kind, mode, data) = match.destructured
        return runCatching {
            val rawBytes = NatBeamCrypto.decodeBase64Url(data)
            val jsonBytes = if (mode == "z") {
                val inflater = Inflater(true)
                inflater.setInput(rawBytes)
                val out = ByteArrayOutputStream()
                val buf = ByteArray(1024)
                while (!inflater.finished()) {
                    val n = inflater.inflate(buf)
                    if (n == 0 && inflater.needsInput()) break
                    out.write(buf, 0, n)
                }
                inflater.end()
                out.toByteArray()
            } else rawBytes
            val sdp = JSONObject(String(jsonBytes, Charsets.UTF_8)).optString("s", "")
            if (sdp.isNotBlank()) kind to sdp else null
        }.getOrNull()
    }

    fun resolveHostWins(
        selfIsHost: Boolean,
        selfCreatedAt: Long,
        selfInstanceId: String,
        remoteIsHost: Boolean,
        remoteCreatedAt: Long,
        remoteInstanceId: String
    ): Boolean = when {
        selfIsHost && remoteIsHost ->
            if (selfCreatedAt != remoteCreatedAt) selfCreatedAt < remoteCreatedAt
            else selfInstanceId < remoteInstanceId
        !selfIsHost && !remoteIsHost -> selfInstanceId < remoteInstanceId
        else -> selfIsHost
    }

    fun canProcessControl(verified: Boolean, approved: Boolean, kind: String): Boolean {
        if (kind in PRE_ADMISSION_KINDS) return true
        return verified && approved
    }

    fun canProcessBinary(verified: Boolean, approved: Boolean): Boolean = verified && approved

    fun canonicalizeWss(raw: String): String? = runCatching {
        val uri = URI(raw.trim())
        if (!uri.scheme.equals("wss", ignoreCase = true)) return null
        val host = uri.host?.lowercase() ?: return null
        val port = if (uri.port > 0 && uri.port != 443) ":\${uri.port}" else ""
        val path = uri.rawPath.orEmpty().trimEnd('/')
        val query = uri.rawQuery?.let { "?\$it" } ?: ""
        "wss://\$host\$port\$path\$query"
    }.getOrNull()

    fun isValidTurnUrl(raw: String): Boolean {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return true
        return Regex("^turns?:[^/\\\\s]+(:\\\\d+)?(\\\\?.*)?$", RegexOption.IGNORE_CASE).matches(trimmed)
    }

    fun mergeTrackers(
        custom: List<String>,
        feed: List<String>,
        defaults: List<String> = DEFAULT_TRACKERS,
        maxCount: Int = MAX_ACTIVE_TRACKERS
    ): List<String> {
        val seen = LinkedHashSet<String>()
        listOf(custom, feed, defaults).forEach { list ->
            list.forEach { raw ->
                val canon = canonicalizeWss(raw)
                if (canon != null && seen.add(canon) && seen.size >= maxCount) {
                    return seen.toList()
                }
            }
        }
        return seen.toList()
    }

    fun sanitizeFileName(name: String): String =
        name.replace(Regex("[\\\\\\\\/:*?\\"<>|\\\\u0000-\\\\u001f]"), "_")
            .trim()
            .take(180)
            .ifEmpty { "file.bin" }

    fun pathLabel(candidateType: String, transport: TransportKind): String = when (transport) {
        TransportKind.DIRECT_LAN -> "Local Wi-Fi (Direct TCP)"
        TransportKind.WIFI_DIRECT -> "Wi-Fi Direct (P2P)"
        TransportKind.WEBRTC -> when (candidateType.lowercase()) {
            "host" -> "Local Wi-Fi (LAN)"
            "srflx" -> "Direct NAT (STUN)"
            "prflx" -> "Peer-reflexive NAT"
            "relay" -> "Relay (TURN)"
            else -> "Direct P2P"
        }
    }

    fun formatBytes(bytes: Long): String {
        if (bytes <= 0L) return "0 B"
        val units = arrayOf("B", "KB", "MB", "GB", "TB")
        var idx = 0
        var value = bytes.toDouble()
        while (value >= 1024.0 && idx < units.lastIndex) {
            value /= 1024.0
            idx++
        }
        return if (idx == 0) "\${value.toInt()} B"
        else if (value >= 100.0) "%.0f %s".format(value, units[idx])
        else "%.1f %s".format(value, units[idx])
    }

    fun formatSpeed(bytesPerSec: Long): String =
        if (bytesPerSec <= 0L) "0 B/s" else "\${formatBytes(bytesPerSec)}/s"

    fun formatEta(remainingBytes: Long, bytesPerSec: Long): String {
        if (bytesPerSec <= 0L || remainingBytes <= 0L) return "—"
        val sec = (remainingBytes + bytesPerSec - 1) / bytesPerSec
        return when {
            sec < 60 -> "\${sec}s"
            sec < 3600 -> "\${sec / 60}m \${sec % 60}s"
            else -> "\${sec / 3600}h \${(sec % 3600) / 60}m"
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/crypto/HostIdentityStore.kt',
    category: 'core',
    summary: 'Non-exportable Android Keystore P-256 host identity; interoperable DER ECDSA signatures and invite public-key pinning',
    content: `package com.natbeam.app.crypto

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec

object HostIdentityStore {
    private const val KEY_ALIAS = "natbeam.host.identity.p256.v1"
    private val PROOF_FIELDS = listOf(
        "kind", "name", "deviceType", "os", "browser", "isHost", "createdAt",
        "instanceId", "issuedAt", "recipientInstanceId", "recipientChallenge", "challenge"
    )

    private fun keyStore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun loadOrCreate(context: Context): KeyPair {
        val store = keyStore()
        if (store.containsAlias(KEY_ALIAS)) {
            val privateKey = store.getKey(KEY_ALIAS, null) as java.security.PrivateKey
            val publicKey = store.getCertificate(KEY_ALIAS).publicKey
            return KeyPair(publicKey, privateKey)
        }
        val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
        generator.initialize(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(false)
                .build()
        )
        return generator.generateKeyPair()
    }

    private fun unsignedFixed(value: BigInteger, size: Int): ByteArray {
        val raw = value.toByteArray().let { if (it.size > 1 && it[0] == 0.toByte()) it.copyOfRange(1, it.size) else it }
        require(raw.size <= size) { "Invalid P-256 coordinate" }
        return ByteArray(size - raw.size) + raw
    }

    fun publicKeyParam(context: Context): String {
        val publicKey = loadOrCreate(context).public as ECPublicKey
        val jwk = JSONObject()
            .put("kty", "EC")
            .put("crv", "P-256")
            .put("x", NatBeamCrypto.encodeBase64Url(unsignedFixed(publicKey.w.affineX, 32)))
            .put("y", NatBeamCrypto.encodeBase64Url(unsignedFixed(publicKey.w.affineY, 32)))
            .put("ext", true)
        return NatBeamCrypto.encodeBase64Url(jwk.toString().toByteArray(Charsets.UTF_8))
    }

    private fun proofPayload(room: String, message: JSONObject): ByteArray {
        val lines = PROOF_FIELDS.map { field ->
            val value = message.opt(field)
            "\$field=\${if (value == null || value == JSONObject.NULL) "" else value.toString()}"
        }
        return ("NATBEAM-HOST-PROOF-v1\\n\$room\\n" + lines.joinToString("\\n")).toByteArray(Charsets.UTF_8)
    }

    fun sign(context: Context, room: String, message: JSONObject): String {
        val keyPair = loadOrCreate(context)
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(keyPair.private)
        signer.update(proofPayload(room, message))
        return NatBeamCrypto.encodeBase64Url(signer.sign())
    }

    fun verify(hostKeyParam: String, room: String, message: JSONObject, signatureB64u: String): Boolean = runCatching {
        val jwk = JSONObject(String(NatBeamCrypto.decodeBase64Url(hostKeyParam), Charsets.UTF_8))
        require(jwk.optString("kty") == "EC" && jwk.optString("crv") == "P-256")
        val params = AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }
            .getParameterSpec(ECParameterSpec::class.java)
        val point = ECPoint(
            BigInteger(1, NatBeamCrypto.decodeBase64Url(jwk.getString("x"))),
            BigInteger(1, NatBeamCrypto.decodeBase64Url(jwk.getString("y")))
        )
        val publicKey = KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(point, params))
        val verifier = Signature.getInstance("SHA256withECDSA")
        verifier.initVerify(publicKey)
        verifier.update(proofPayload(room, message))
        verifier.verify(NatBeamCrypto.decodeBase64Url(signatureB64u))
    }.getOrDefault(false)

    fun isValidPublicKeyParam(value: String): Boolean = runCatching {
        val jwk = JSONObject(String(NatBeamCrypto.decodeBase64Url(value), Charsets.UTF_8))
        jwk.optString("kty") == "EC" && jwk.optString("crv") == "P-256" &&
            NatBeamCrypto.decodeBase64Url(jwk.getString("x")).size == 32 &&
            NatBeamCrypto.decodeBase64Url(jwk.getString("y")).size == 32
    }.getOrDefault(false)
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/storage/SecureSettingsStore.kt',
    category: 'core',
    summary: 'EncryptedSharedPreferences store for TURN credentials, custom trackers, base URL, device name, Wi-Fi Direct, and feed cache',
    content: `package com.natbeam.app.storage

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.natbeam.app.model.AppSettings
import com.natbeam.app.model.TurnSettings
import com.natbeam.app.protocol.NatBeamProtocol
import org.json.JSONArray

class SecureSettingsStore(context: Context) {
    private val prefs: SharedPreferences = runCatching {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "natbeam_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }.getOrElse {
        context.getSharedPreferences("natbeam_fallback_prefs", Context.MODE_PRIVATE)
    }

    fun loadSettings(): AppSettings {
        val defaultName = Build.MODEL?.takeIf { it.isNotBlank() } ?: "Android Phone"
        val customJson = prefs.getString("custom_trackers", "[]") ?: "[]"
        val custom = runCatching {
            val arr = JSONArray(customJson)
            (0 until arr.length()).mapNotNull { NatBeamProtocol.canonicalizeWss(arr.getString(it)) }
        }.getOrDefault(emptyList())

        return AppSettings(
            webBaseUrl = NatBeamProtocol.normalizeWebBaseUrl(
                prefs.getString("web_base_url", NatBeamProtocol.DEFAULT_WEB_BASE_URL)
                    ?: NatBeamProtocol.DEFAULT_WEB_BASE_URL
            ),
            deviceName = prefs.getString("device_name", defaultName)?.take(40) ?: defaultName,
            customTrackers = custom,
            turn = TurnSettings(
                enabled = prefs.getBoolean("turn_enabled", false),
                url = prefs.getString("turn_url", "") ?: "",
                username = prefs.getString("turn_user", "") ?: "",
                credential = prefs.getString("turn_pass", "") ?: ""
            ),
            autoAccept = prefs.getBoolean("auto_accept", false),
            wifiDirectEnabled = prefs.getBoolean("wifi_direct_enabled", false)
        )
    }

    fun saveSettings(settings: AppSettings) {
        val arr = JSONArray()
        settings.customTrackers.mapNotNull { NatBeamProtocol.canonicalizeWss(it) }.forEach { arr.put(it) }
        prefs.edit()
            .putString("web_base_url", NatBeamProtocol.normalizeWebBaseUrl(settings.webBaseUrl))
            .putString("device_name", settings.deviceName.trim().take(40))
            .putString("custom_trackers", arr.toString())
            .putBoolean("turn_enabled", settings.turn.enabled)
            .putString("turn_url", settings.turn.url.trim())
            .putString("turn_user", settings.turn.username.trim())
            .putString("turn_pass", settings.turn.credential)
            .putBoolean("auto_accept", settings.autoAccept)
            .putBoolean("wifi_direct_enabled", settings.wifiDirectEnabled)
            .apply()
    }

    fun loadCachedFeed(): Pair<List<String>, Long> {
        val ts = prefs.getLong("feed_ts", 0L)
        val raw = prefs.getString("feed_urls", "[]") ?: "[]"
        val urls = runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { NatBeamProtocol.canonicalizeWss(arr.getString(it)) }
        }.getOrDefault(emptyList())
        return urls to ts
    }

    fun saveCachedFeed(urls: List<String>, timestamp: Long) {
        val arr = JSONArray()
        urls.forEach { arr.put(it) }
        prefs.edit()
            .putLong("feed_ts", timestamp)
            .putString("feed_urls", arr.toString())
            .apply()
    }

    fun clearFeedCache() {
        prefs.edit().remove("feed_ts").remove("feed_urls").apply()
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/storage/TempTransferStorage.kt',
    category: 'core',
    summary: 'Private cacheDir RandomAccessFile streaming, SHA-256 verify, atomic MediaStore export returning saved Uri for Open action',
    content: `package com.natbeam.app.storage

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import com.natbeam.app.crypto.NatBeamCrypto
import com.natbeam.app.crypto.NatBeamCrypto.toHex
import com.natbeam.app.protocol.NatBeamProtocol
import java.io.File
import java.io.FileInputStream
import java.io.RandomAccessFile

class TempTransferStorage(private val context: Context) {
    private val tempDir: File = File(context.cacheDir, "natbeam_tmp").apply { mkdirs() }

    fun cleanupStaleFiles() {
        tempDir.listFiles()?.forEach { file -> runCatching { file.delete() } }
    }

    private fun safeId(transferId: String): String =
        transferId.replace(Regex("[^A-Za-z0-9_-]"), "_").take(80).ifEmpty { "xfer" }

    fun createOrOpenTempFile(transferId: String): File = File(tempDir, "\${safeId(transferId)}.part")

    fun deleteTempFile(transferId: String) {
        runCatching {
            val file = File(tempDir, "\${safeId(transferId)}.part")
            if (file.exists()) file.delete()
        }
    }

    fun writeChunkAtOffset(file: File, offset: Long, data: ByteArray) {
        RandomAccessFile(file, "rw").use { raf ->
            raf.seek(offset)
            raf.write(data)
        }
    }

    fun verifySha256(file: File, expectedSha256: String): Boolean {
        if (!file.isFile || !NatBeamProtocol.isValidSha256Hex(expectedSha256)) return false
        val digest = NatBeamCrypto.newSha256()
        FileInputStream(file).use { input ->
            val buf = ByteArray(128 * 1024)
            while (true) {
                val read = input.read(buf)
                if (read <= 0) break
                digest.update(buf, 0, read)
            }
        }
        return NatBeamCrypto.constantTimeEqualsHex(digest.digest().toHex(), expectedSha256.lowercase())
    }

    /**
     * Verifies SHA-256 and atomically exports the temp file into Downloads/NATBeam/ via MediaStore.
     * Returns the saved content Uri on success, or null if verification/export failed.
     * Always deletes the temporary cache file before returning.
     */
    fun verifyAndExportAtomically(
        transferId: String,
        displayName: String,
        mimeType: String,
        expectedSha256: String
    ): Uri? {
        val tempFile = createOrOpenTempFile(transferId)
        if (!tempFile.exists()) return null

        if (!verifySha256(tempFile, expectedSha256)) {
            deleteTempFile(transferId)
            return null
        }

        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
            put(MediaStore.MediaColumns.MIME_TYPE, mimeType.ifBlank { "application/octet-stream" })
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                put(MediaStore.MediaColumns.RELATIVE_PATH, "\${Environment.DIRECTORY_DOWNLOADS}/NATBeam")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
        }

        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: run {
            deleteTempFile(transferId)
            return null
        }

        return try {
            resolver.openOutputStream(uri)?.use { out ->
                FileInputStream(tempFile).use { input ->
                    val buffer = ByteArray(128 * 1024)
                    while (true) {
                        val n = input.read(buffer)
                        if (n <= 0) break
                        out.write(buffer, 0, n)
                    }
                    out.flush()
                }
            } ?: throw IllegalStateException("MediaStore output stream unavailable")

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val ready = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
                resolver.update(uri, ready, null, null)
            }
            uri
        } catch (_: Exception) {
            runCatching { resolver.delete(uri, null, null) }
            null
        } finally {
            deleteTempFile(transferId)
        }
    }
}
`,
  },
];
