import type { AndroidProjectFile } from './types';

export const UI_AND_TEST_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/java/com/natbeam/app/ui/QrCodeGenerator.kt',
    category: 'ui',
    summary: 'ZXing crisp monochrome QR bitmap generator encoding full HTTPS invite URLs or NB1/NB2 tokens',
    content: `package com.natbeam.app.ui

import android.graphics.Bitmap
import android.graphics.Color
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel

object QrCodeGenerator {
    fun generate(content: String, sizePx: Int = 560): Bitmap? {
        if (content.isBlank()) return null
        return runCatching {
            val hints = mapOf(
                EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M,
                EncodeHintType.MARGIN to 2,
                EncodeHintType.CHARACTER_SET to "UTF-8"
            )
            val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx, hints)
            val width = matrix.width
            val height = matrix.height
            val pixels = IntArray(width * height)
            val dark = Color.parseColor("#0F172A")
            val light = Color.WHITE
            for (y in 0 until height) {
                val offset = y * width
                for (x in 0 until width) {
                    pixels[offset + x] = if (matrix.get(x, y)) dark else light
                }
            }
            Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888)
        }.getOrNull()
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/ui/QrScannerScreen.kt',
    category: 'ui',
    summary: 'CameraX + ML Kit QR scanner with viewfinder overlay, torch toggle, and gallery image fallback',
    content: `package com.natbeam.app.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.FlashOff
import androidx.compose.material.icons.outlined.FlashOn
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@OptIn(ExperimentalGetImage::class)
@Composable
fun QrScannerScreen(
    onQrScanned: (String) -> Unit,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var hasPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    var torchOn by remember { mutableStateOf(false) }
    var galleryMessage by remember { mutableStateOf("") }
    var boundCamera by remember { mutableStateOf<Camera?>(null) }
    val delivered = remember { AtomicBoolean(false) }

    val scanner = remember {
        val options = BarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build()
        BarcodeScanning.getClient(options)
    }
    val executor = remember { Executors.newSingleThreadExecutor() }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted -> hasPermission = granted }

    val galleryLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        galleryMessage = "Scanning image…"
        runCatching {
            val image = InputImage.fromFilePath(context, uri)
            scanner.process(image)
                .addOnSuccessListener { barcodes ->
                    val value = barcodes.firstNotNullOfOrNull { it.rawValue?.takeIf { s -> s.isNotBlank() } }
                    if (value != null && delivered.compareAndSet(false, true)) {
                        onQrScanned(value)
                    } else {
                        galleryMessage = "No QR code found in the selected image."
                    }
                }
                .addOnFailureListener {
                    galleryMessage = "Could not read QR code from that image."
                }
        }.onFailure {
            galleryMessage = "Could not open the selected image."
        }
    }

    LaunchedEffect(Unit) {
        if (!hasPermission) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            runCatching { boundCamera?.cameraControl?.enableTorch(false) }
            scanner.close()
            executor.shutdown()
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0F172A))
    ) {
        if (hasPermission) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    val previewView = PreviewView(ctx)
                    val providerFuture = ProcessCameraProvider.getInstance(ctx)
                    providerFuture.addListener({
                        runCatching {
                            val provider = providerFuture.get()
                            val preview = Preview.Builder().build().also {
                                it.surfaceProvider = previewView.surfaceProvider
                            }
                            val analysis = ImageAnalysis.Builder()
                                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                .build()
                            analysis.setAnalyzer(executor) { imageProxy ->
                                val mediaImage = imageProxy.image
                                if (mediaImage != null && !delivered.get()) {
                                    val input = InputImage.fromMediaImage(
                                        mediaImage,
                                        imageProxy.imageInfo.rotationDegrees
                                    )
                                    scanner.process(input)
                                        .addOnSuccessListener { barcodes ->
                                            val raw = barcodes.firstNotNullOfOrNull {
                                                it.rawValue?.takeIf { s -> s.isNotBlank() }
                                            }
                                            if (raw != null && delivered.compareAndSet(false, true)) {
                                                onQrScanned(raw)
                                            }
                                        }
                                        .addOnCompleteListener { imageProxy.close() }
                                } else {
                                    imageProxy.close()
                                }
                            }
                            provider.unbindAll()
                            boundCamera = provider.bindToLifecycle(
                                lifecycleOwner,
                                CameraSelector.DEFAULT_BACK_CAMERA,
                                preview,
                                analysis
                            )
                        }
                    }, ContextCompat.getMainExecutor(ctx))
                    previewView
                }
            )

            Box(
                modifier = Modifier
                    .align(Alignment.Center)
                    .size(240.dp)
                    .border(2.5.dp, Color.White.copy(alpha = 0.9f), RoundedCornerShape(24.dp))
            )
        } else {
            Column(
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(32.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = "Camera access needed",
                    color = Color.White,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Grant camera permission to scan QR codes, or pick a screenshot from your gallery.",
                    color = Color(0xFFCBD5E1),
                    fontSize = 13.sp,
                    textAlign = TextAlign.Center
                )
                Spacer(Modifier.height(18.dp))
                Button(
                    onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                    colors = ButtonDefaults.buttonColors(containerColor = NatBeamColors.BrandBlue),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Text("Allow Camera")
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .safeDrawingPadding()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(
                onClick = onClose,
                modifier = Modifier
                    .size(44.dp)
                    .background(Color.Black.copy(alpha = 0.45f), CircleShape)
            ) {
                Icon(Icons.Outlined.Close, contentDescription = "Close scanner", tint = Color.White)
            }

            Text(
                text = "Scan QR Code",
                color = Color.White,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold
            )

            if (hasPermission && boundCamera?.cameraInfo?.hasFlashUnit() == true) {
                IconButton(
                    onClick = {
                        val next = !torchOn
                        torchOn = next
                        runCatching { boundCamera?.cameraControl?.enableTorch(next) }
                    },
                    modifier = Modifier
                        .size(44.dp)
                        .background(Color.Black.copy(alpha = 0.45f), CircleShape)
                ) {
                    Icon(
                        if (torchOn) Icons.Outlined.FlashOn else Icons.Outlined.FlashOff,
                        contentDescription = if (torchOn) "Turn off torch" else "Turn on torch",
                        tint = Color.White
                    )
                }
            } else {
                Spacer(Modifier.size(44.dp))
            }
        }

        Column(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .safeDrawingPadding()
                .padding(horizontal = 24.dp, vertical = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            if (galleryMessage.isNotBlank()) {
                Text(
                    text = galleryMessage,
                    color = Color(0xFFFDE68A),
                    fontSize = 12.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(bottom = 10.dp)
                )
            }
            Text(
                text = "Scan a NATBeam invite QR or NB1/NB2 handshake QR",
                color = Color.White.copy(alpha = 0.9f),
                fontSize = 13.sp,
                textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(14.dp))
            OutlinedButton(
                onClick = {
                    galleryLauncher.launch(
                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                    )
                },
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = Color.Black.copy(alpha = 0.45f),
                    contentColor = Color.White
                )
            ) {
                Icon(
                    Icons.Outlined.Image,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.size(8.dp))
                Text("Scan from Gallery", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/ui/NatBeamTheme.kt',
    category: 'ui',
    summary: 'Calm Material 3 theme using exact hex color tokens matching the NATBeam web app 1:1',
    content: `package com.natbeam.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object NatBeamColors {
    val CanvasBg = Color(0xFFF5F7FA)
    val SurfaceWhite = Color(0xFFFFFFFF)
    val SurfaceMuted = Color(0xFFF0F3F8)
    val LineBorder = Color(0xFFE2E8F0)
    val DashedBorder = Color(0xFFCBD5E1)
    val InkDark = Color(0xFF0F172A)
    val InkSecondary = Color(0xFF475569)
    val InkSubtle = Color(0xFF64748B)
    val BrandBlue = Color(0xFF0D4A7D)
    val BrandBlueSoft = Color(0xFFEAF2F8)
    val BrandBorder = Color(0xFFBFDBFE)
    val OkGreen = Color(0xFF0D7A55)
    val OkSoft = Color(0xFFECFDF5)
    val WarnAmber = Color(0xFFB45309)
    val WarnInk = Color(0xFF78350F)
    val WarnSoft = Color(0xFFFFFBEB)
    val WarnBorder = Color(0xFFFDE68A)
    val BadRed = Color(0xFFB91C1C)
    val BadSoft = Color(0xFFFEF2F2)
    val BadBorder = Color(0xFFFECACA)
    val TrackBg = Color(0xFFE2E8F0)
}

private val LightPalette = lightColorScheme(
    primary = NatBeamColors.BrandBlue,
    onPrimary = Color.White,
    primaryContainer = NatBeamColors.BrandBlueSoft,
    onPrimaryContainer = NatBeamColors.BrandBlue,
    background = NatBeamColors.CanvasBg,
    onBackground = NatBeamColors.InkDark,
    surface = NatBeamColors.SurfaceWhite,
    onSurface = NatBeamColors.InkDark,
    surfaceVariant = NatBeamColors.SurfaceMuted,
    onSurfaceVariant = NatBeamColors.InkSecondary,
    outline = NatBeamColors.LineBorder,
    error = NatBeamColors.BadRed,
    errorContainer = NatBeamColors.BadSoft
)

@Composable
fun NatBeamTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = LightPalette,
        content = content
    )
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/ui/NatBeamViewModel.kt',
    category: 'ui',
    summary: 'Full end-to-end orchestrator: WebTorrent + WebRTC, Direct LAN TCP, Wi-Fi Direct, NB1/NB2, streaming transfers w/ background SHA-256 & Pause/Resume, FGS, Share Target',
    content: `package com.natbeam.app.ui

import android.Manifest
import android.app.Application
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.OpenableColumns
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import com.natbeam.app.crypto.NatBeamCrypto
import com.natbeam.app.crypto.HostIdentityStore
import com.natbeam.app.crypto.NatBeamCrypto.toHex
import com.natbeam.app.discovery.LanDiscoveryManager
import android.net.wifi.p2p.WifiP2pDevice
import com.natbeam.app.discovery.WifiDirectManager
import com.natbeam.app.model.AppSettings
import com.natbeam.app.model.NatBeamUiState
import com.natbeam.app.model.PeerAdmission
import com.natbeam.app.model.PeerState
import com.natbeam.app.model.QueuedShareFile
import com.natbeam.app.model.SharedNoteState
import com.natbeam.app.model.TrackerState
import com.natbeam.app.model.TrackerStatus
import com.natbeam.app.model.TransferDirection
import com.natbeam.app.model.TransferState
import com.natbeam.app.model.TransferStatus
import com.natbeam.app.model.TransportKind
import com.natbeam.app.model.WifiDirectPeerState
import com.natbeam.app.protocol.NatBeamProtocol
import com.natbeam.app.service.TransferForegroundService
import com.natbeam.app.signaling.WebTorrentTrackerClient
import com.natbeam.app.storage.SecureSettingsStore
import com.natbeam.app.storage.TempTransferStorage
import com.natbeam.app.transport.DirectLanTransport
import com.natbeam.app.transport.WebRtcTransportManager
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.WebSocket
import org.json.JSONObject
import org.webrtc.DataChannel
import org.webrtc.PeerConnection
import java.io.File
import java.net.Socket
import java.util.BitSet
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class NatBeamViewModel(
    application: Application,
    private val savedStateHandle: SavedStateHandle
) : AndroidViewModel(application) {

    private data class PeerSession(
        val id: String,
        val transport: TransportKind,
        var instanceId: String = "",
        var localChallenge: String = UUID.randomUUID().toString().replace("-", ""),
        var remoteChallenge: String = "",
        var pc: PeerConnection? = null,
        var dc: DataChannel? = null,
        var socket: Socket? = null,
        var verified: Boolean = false,
        var approved: Boolean = false,
        var remoteIsHost: Boolean = false,
        var remoteCreatedAt: Long = 0L,
        var name: String = "Remote device",
        var deviceType: String = "desktop",
        var os: String = "",
        var browser: String = "",
        var candidateType: String = "direct",
        var remoteIp: String? = null,
        var remotePort: Int? = null,
        var protocol: String? = null,
        var rttMs: Int? = null,
        var maxMsgSize: Int = 64 * 1024
    )

    private class ActiveSend(
        val id: String,
        val peerId: String,
        val uri: Uri,
        var name: String,
        var size: Long,
        var mime: String,
        val chunkSize: Int,
        val paused: AtomicBoolean = AtomicBoolean(false),
        val cancelled: AtomicBoolean = AtomicBoolean(false),
        val sentBytes: AtomicLong = AtomicLong(0L),
        var resumeOffset: Long = 0L,
        var job: Job? = null,
        val acceptance: CompletableDeferred<Boolean> = CompletableDeferred()
    )

    private data class ActiveReceive(
        val id: String,
        val peerId: String,
        val name: String,
        val size: Long,
        val mime: String,
        val chunkSize: Int,
        val totalChunks: Long,
        var tempFile: File? = null,
        var accepted: Boolean = false,
        var receivedBytes: Long = 0L,
        val receivedChunks: BitSet = BitSet(),
        var expectedSha256: String = "",
        var doneReceived: Boolean = false,
        var exportStarted: Boolean = false,
        val startMs: Long = System.currentTimeMillis(),
        var lastUiMs: Long = 0L,
        var lastNotifMs: Long = 0L
    )

    private val appContext = application.applicationContext
    private val settingsStore = SecureSettingsStore(appContext)
    private val tempStorage = TempTransferStorage(appContext)
    private val trackerClient = WebTorrentTrackerClient()
    private val lanDiscovery = LanDiscoveryManager(appContext)
    private val rtcManager = WebRtcTransportManager(appContext)
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val wakeLock = (appContext.getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "natbeam:transfer")

    private val instanceId = UUID.randomUUID().toString().replace("-", "").take(12)
    private val createdAt = System.currentTimeMillis()
    private var peerId = NatBeamProtocol.generatePeerId()

    private var roomCode: String = ""
    private var roomKeyBytes: ByteArray = ByteArray(32)
    private var roomKeyB64u: String = ""
    private var hostPublicKeyParam: String = ""
    private var infoHashBinary: String = ""
    private var isHostRole: Boolean = true
    private var blockedReason: String = ""
    private var lanPort: Int = 0

    private var lanTransport: DirectLanTransport? = null
    private var wifiDirectManager: WifiDirectManager? = null
    private var wifiDirectDevices: List<WifiP2pDevice> = emptyList()
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var observedNetwork: Network? = null
    private var recoveryJob: Job? = null

    private val trackerSockets = ConcurrentHashMap<String, WebSocket>()
    private val trackerMap = ConcurrentHashMap<String, TrackerState>()
    private val pendingOffers = ConcurrentHashMap<String, Pair<PeerConnection, DataChannel>>()
    private var pendingDirectOfferPc: PeerConnection? = null

    private val sessions = ConcurrentHashMap<String, PeerSession>()
    private val socketToSessionId = ConcurrentHashMap<Socket, String>()
    private val activeSends = ConcurrentHashMap<String, ActiveSend>()
    private val activeReceives = ConcurrentHashMap<String, ActiveReceive>()
    private val earlyChunks = ConcurrentHashMap<String, MutableList<Pair<Long, ByteArray>>>()

    private var feedTrackers: List<String> = emptyList()
    private var feedUpdatedAt: Long = 0L

    private val _uiState = MutableStateFlow(NatBeamUiState(settings = settingsStore.loadSettings()))
    val uiState: StateFlow<NatBeamUiState> = _uiState.asStateFlow()

    init {
        TransferForegroundService.onCancelRequested = { cancelAllActiveTransfers() }

        val (cachedUrls, cachedTs) = settingsStore.loadCachedFeed()
        feedTrackers = cachedUrls
        feedUpdatedAt = cachedTs

        registerConnectivityMonitor()

        val savedHostRoom = savedStateHandle.get<String>("host_room_code")
        val savedHostKey = savedStateHandle.get<String>("host_room_key")
        if (!savedHostRoom.isNullOrBlank() && !savedHostKey.isNullOrBlank()) {
            startRoom(savedHostRoom, savedHostKey, asHost = true)
        } else {
            val newRoom = NatBeamProtocol.generateRoomCode()
            val newKey = NatBeamCrypto.encodeBase64Url(NatBeamCrypto.generateRoomKeyBytes())
            savedStateHandle["host_room_code"] = newRoom
            savedStateHandle["host_room_key"] = newKey
            startRoom(newRoom, newKey, asHost = true)
        }

        if (System.currentTimeMillis() - feedUpdatedAt > NatBeamProtocol.FEED_TTL_MS || feedTrackers.isEmpty()) {
            viewModelScope.launch { syncLiveTrackers(force = false) }
        }
    }

    fun currentInviteUrl(): String =
        NatBeamProtocol.buildInviteUrl(_uiState.value.settings.webBaseUrl, roomCode, roomKeyB64u, hostPublicKeyParam)

    fun startRoom(code: String, keyB64u: String?, asHost: Boolean, hostKeyParam: String? = null) {
        val normalized = NatBeamProtocol.normalizeRoomCode(code)
        val savedHost = savedStateHandle.get<String>("host_room_code")
        isHostRole = asHost || (savedHost != null && savedHost == normalized)
        val existingHostKey = savedStateHandle.get<String>("host_room_key")
        val suppliedKey = keyB64u?.takeIf { it.isNotBlank() }
            ?.let { runCatching { NatBeamCrypto.decodeBase64Url(it) }.getOrNull() }
            ?.takeIf { it.size == 32 }
        val restoredHostKey = if (savedHost == normalized && !existingHostKey.isNullOrBlank()) {
            runCatching { NatBeamCrypto.decodeBase64Url(existingHostKey) }.getOrNull()?.takeIf { it.size == 32 }
        } else null
        val keyBytes = if (isHostRole) {
            suppliedKey ?: restoredHostKey ?: NatBeamCrypto.generateRoomKeyBytes()
        } else {
            suppliedKey ?: run {
                showNotice("Incomplete invitation", "Join using the complete invite link or QR code. A room code alone does not contain the encryption key.", isError = true)
                return
            }
        }
        val encodedKey = NatBeamCrypto.encodeBase64Url(keyBytes)
        if (isHostRole) {
            hostPublicKeyParam = runCatching { HostIdentityStore.publicKeyParam(appContext) }.getOrElse {
                showNotice("Host identity unavailable", it.message ?: "Could not access Android Keystore.", isError = true)
                return
            }
            savedStateHandle["host_room_code"] = normalized
            savedStateHandle["host_room_key"] = encodedKey
        } else {
            if (hostKeyParam.isNullOrBlank() || !HostIdentityStore.isValidPublicKeyParam(hostKeyParam)) {
                showNotice("Incomplete invitation", "This invite has no valid host identity. Ask the host to share a fresh invite link or QR code.", isError = true)
                return
            }
            hostPublicKeyParam = hostKeyParam
            savedStateHandle["host_room_code"] = null
            savedStateHandle["host_room_key"] = null
        }

        roomCode = normalized
        roomKeyBytes = keyBytes
        roomKeyB64u = encodedKey
        infoHashBinary = NatBeamCrypto.toLatin1String(NatBeamCrypto.deriveInfoHash(normalized))
        peerId = NatBeamProtocol.generatePeerId()
        blockedReason = ""

        tearDownTransports()
        tempStorage.cleanupStaleFiles()

        val sas = NatBeamCrypto.computeSasWords(normalized, encodedKey)
        _uiState.update {
            it.copy(
                roomCode = normalized,
                sasWords = "\${sas[0]}-\${sas[1]}",
                isHost = isHostRole,
                blockedReason = "",
                peers = emptyList(),
                transfers = emptyList(),
                notes = emptyList(),
                directSignalOut = "",
                directSignalStatus = "",
                noticeTitle = "",
                noticeMessage = "",
                noticeIsError = false
            )
        }

        startLanLayer()
        startWifiDirectIfEnabled()
        reconnectTrackers()
    }

    fun joinRoomInput(rawInput: String): String? {
        val parsed = NatBeamProtocol.parseInviteInput(rawInput)
            ?: return "Enter a valid NATBeam invitation link."
        if (parsed.key.isNullOrBlank() || parsed.hostKey.isNullOrBlank()) {
            return "A room code is not enough. Paste the complete invite link or scan its QR code."
        }
        startRoom(parsed.room, parsed.key, asHost = false, hostKeyParam = parsed.hostKey)
        return null
    }

    fun handleQrPayload(rawText: String) {
        val trimmed = rawText.trim()
        if (trimmed.startsWith("NB1:") || trimmed.startsWith("NB2:")) {
            applyDirectSignal(trimmed)
            return
        }
        val parsed = NatBeamProtocol.parseInviteInput(trimmed)
        if (parsed != null && !parsed.key.isNullOrBlank() && !parsed.hostKey.isNullOrBlank()) {
            startRoom(parsed.room, parsed.key, asHost = false, hostKeyParam = parsed.hostKey)
        } else {
            showNotice("Invalid invitation QR", "Scan the complete NATBeam invite QR code. A room code alone cannot authenticate the host.", isError = true)
        }
    }

    fun handleDeepLink(uri: Uri) {
        val parsed = NatBeamProtocol.parseInviteInput(uri.toString()) ?: return
        val savedHost = savedStateHandle.get<String>("host_room_code")
        val asHost = savedHost != null && savedHost == parsed.room
        if (asHost) startRoom(parsed.room, parsed.key ?: savedStateHandle.get<String>("host_room_key"), asHost = true)
        else startRoom(parsed.room, parsed.key, asHost = false, hostKeyParam = parsed.hostKey)
    }

    fun enqueueSharedUris(uris: List<Uri>) {
        if (uris.isEmpty()) return
        viewModelScope.launch(Dispatchers.IO) {
            val items = uris.mapNotNull { uri ->
                val meta = queryFileMeta(uri)
                QueuedShareFile(uri.toString(), meta.name, meta.size)
            }
            if (items.isNotEmpty()) {
                _uiState.update { state -> state.copy(queuedShares = (state.queuedShares + items).distinctBy { it.uriString }) }
                val hasApproved = sessions.values.any { it.verified && it.approved }
                if (hasApproved && blockedReason.isEmpty()) {
                    sendQueuedShares()
                }
            }
        }
    }

    fun sendQueuedShares() {
        val queued = _uiState.value.queuedShares
        if (queued.isEmpty()) return
        val uris = queued.map { Uri.parse(it.uriString) }
        _uiState.update { it.copy(queuedShares = emptyList()) }
        sendFiles(uris)
    }

    fun clearQueuedShares() {
        _uiState.update { it.copy(queuedShares = emptyList()) }
    }

    // --- Trackers ---

    fun retryTrackers() {
        reconnectTrackers()
    }

    fun syncLiveTrackers(force: Boolean) {
        if (!force && System.currentTimeMillis() - feedUpdatedAt < NatBeamProtocol.FEED_TTL_MS && feedTrackers.isNotEmpty()) {
            return
        }
        viewModelScope.launch {
            val live = trackerClient.fetchLiveTrackers()
            if (live.isNotEmpty()) {
                feedTrackers = live
                feedUpdatedAt = System.currentTimeMillis()
                settingsStore.saveCachedFeed(live, feedUpdatedAt)
                _uiState.update { it.copy(feedUpdatedAt = feedUpdatedAt) }
                reconnectTrackers()
            }
        }
    }

    fun addCustomTracker(rawUrl: String): String? {
        val canon = NatBeamProtocol.canonicalizeWss(rawUrl) ?: return "Enter a valid wss:// tracker URL."
        val current = _uiState.value.settings
        if (canon in current.customTrackers) return null
        val updated = current.copy(customTrackers = current.customTrackers + canon)
        saveSettings(updated, reconnect = true)
        return null
    }

    fun removeCustomTracker(url: String) {
        val current = _uiState.value.settings
        val updated = current.copy(customTrackers = current.customTrackers.filterNot { it == url })
        saveSettings(updated, reconnect = true)
    }

    private fun reconnectTrackers() {
        trackerSockets.values.forEach { runCatching { it.close(1000, "reset") } }
        trackerSockets.clear()
        trackerMap.clear()

        val custom = _uiState.value.settings.customTrackers
        val merged = NatBeamProtocol.mergeTrackers(custom, feedTrackers)
        merged.forEach { url ->
            trackerMap[url] = TrackerState(url = url, status = TrackerStatus.CONNECTING, isCustom = url in custom)
        }
        publishTrackers()

        merged.forEach { url ->
            val ws = trackerClient.connect(
                url = url,
                onOpen = { socket, rtt ->
                    trackerMap[url] = TrackerState(url, TrackerStatus.CONNECTED, rtt, url in custom)
                    publishTrackers()
                    viewModelScope.launch { announceOffers(socket) }
                },
                onMessage = { socket, json ->
                    handleTrackerMessage(socket, json)
                },
                onState = { stateName ->
                    val status = when (stateName) {
                        "connecting" -> TrackerStatus.CONNECTING
                        "connected" -> TrackerStatus.CONNECTED
                        "closed" -> TrackerStatus.CLOSED
                        else -> TrackerStatus.ERROR
                    }
                    val existing = trackerMap[url]
                    trackerMap[url] = TrackerState(
                        url = url,
                        status = status,
                        latencyMs = if (status == TrackerStatus.CONNECTED) existing?.latencyMs else null,
                        isCustom = url in custom
                    )
                    publishTrackers()
                }
            )
            trackerSockets[url] = ws
        }
    }

    private fun publishTrackers() {
        val sorted = trackerMap.values.sortedWith(
            compareBy<TrackerState>(
                {
                    when (it.status) {
                        TrackerStatus.CONNECTED -> 0
                        TrackerStatus.CONNECTING -> 1
                        TrackerStatus.READY -> 2
                        else -> 3
                    }
                },
                { it.latencyMs ?: Long.MAX_VALUE }
            )
        )
        _uiState.update { it.copy(trackers = sorted, feedUpdatedAt = feedUpdatedAt) }
    }

    private suspend fun announceOffers(socket: WebSocket) {
        if (blockedReason.isNotEmpty()) return
        val offers = mutableListOf<Pair<String, String>>()
        repeat(2) {
            val offerId = NatBeamCrypto.randomBytes(8).toHex()
            val pair = createRtcOfferEntry(offerId)
            if (pair != null) {
                val (pc, dc, sdp) = pair
                pendingOffers[offerId] = pc to dc
                offers.add(offerId to sdp)
            }
        }
        if (offers.isNotEmpty()) {
            socket.send(trackerClient.buildOffersAnnounce(infoHashBinary, peerId, offers))
        }
    }

    private suspend fun createRtcOfferEntry(offerId: String): Triple<PeerConnection, DataChannel, String>? {
        val sessionId = "rtc-\$offerId"
        var dcRef: DataChannel? = null
        val pc = rtcManager.createPeerConnection(
            turn = _uiState.value.settings.turn,
            onDataChannel = { incomingDc ->
                dcRef = incomingDc
                bindDataChannel(sessionId, incomingDc)
            },
            onIceStateChanged = { state ->
                if (state == PeerConnection.IceConnectionState.FAILED ||
                    state == PeerConnection.IceConnectionState.DISCONNECTED
                ) {
                    handleSessionDisconnected(sessionId)
                    scheduleNetworkRecovery()
                }
            }
        ) ?: return null

        val dc = rtcManager.createOrderedDataChannel(pc) ?: run {
            rtcManager.closePeerConnection(pc)
            return null
        }
        dcRef = dc
        val session = PeerSession(id = sessionId, transport = TransportKind.WEBRTC, pc = pc, dc = dc)
        sessions[sessionId] = session
        bindDataChannel(sessionId, dc)

        val sdp = rtcManager.createOfferAndWaitIce(pc, 15_000L) ?: run {
            sessions.remove(sessionId)
            rtcManager.closePeerConnection(pc)
            return null
        }
        return Triple(pc, dcRef ?: dc, sdp)
    }

    private fun handleTrackerMessage(socket: WebSocket, json: JSONObject) {
        if (blockedReason.isNotEmpty()) return
        val remotePeerId = json.optString("peer_id", "")
        if (remotePeerId == peerId) return

        val offerObj = json.optJSONObject("offer")
        val offerId = json.optString("offer_id", "")
        if (offerObj != null && offerId.isNotBlank() && remotePeerId.isNotBlank()) {
            val sdp = offerObj.optString("sdp", "")
            if (sdp.isNotBlank()) {
                viewModelScope.launch {
                    val sessionId = "rtc-ans-\$offerId-\${remotePeerId.take(6)}"
                    val pc = rtcManager.createPeerConnection(
                        turn = _uiState.value.settings.turn,
                        onDataChannel = { dc ->
                            sessions[sessionId]?.dc = dc
                            bindDataChannel(sessionId, dc)
                        },
                        onIceStateChanged = { state ->
                            if (state == PeerConnection.IceConnectionState.FAILED ||
                                state == PeerConnection.IceConnectionState.DISCONNECTED
                            ) {
                                handleSessionDisconnected(sessionId)
                                scheduleNetworkRecovery()
                            }
                        }
                    ) ?: return@launch
                    sessions[sessionId] = PeerSession(id = sessionId, transport = TransportKind.WEBRTC, pc = pc)
                    val answerSdp = rtcManager.createAnswerAndWaitIce(pc, sdp, 15_000L)
                    if (answerSdp != null) {
                        socket.send(
                            trackerClient.buildAnswerAnnounce(infoHashBinary, peerId, remotePeerId, offerId, answerSdp)
                        )
                    } else {
                        sessions.remove(sessionId)
                        rtcManager.closePeerConnection(pc)
                    }
                }
            }
            return
        }

        val answerObj = json.optJSONObject("answer")
        if (answerObj != null && offerId.isNotBlank()) {
            val answerSdp = answerObj.optString("sdp", "")
            val entry = pendingOffers.remove(offerId) ?: return
            if (answerSdp.isNotBlank()) {
                viewModelScope.launch {
                    rtcManager.setRemoteAnswer(entry.first, answerSdp)
                }
            }
        }
    }

    private fun bindDataChannel(sessionId: String, dc: DataChannel) {
        rtcManager.attachDataChannelObserver(
            dc = dc,
            onOpen = {
                val session = sessions[sessionId] ?: return@attachDataChannelObserver
                sendHello(session)
            },
            onClose = {
                handleSessionDisconnected(sessionId)
            },
            onText = { raw ->
                val session = sessions[sessionId] ?: return@attachDataChannelObserver
                val decrypted = runCatching { NatBeamCrypto.decryptControlEnvelope(roomKeyBytes, raw) }.getOrNull()
                    ?: return@attachDataChannelObserver
                handleControlMessage(session, decrypted)
            },
            onBinary = { bytes ->
                val session = sessions[sessionId] ?: return@attachDataChannelObserver
                handleIncomingBinary(session, bytes, isPlainLan = false)
            }
        )
    }

    // --- Direct LAN TCP & Wi-Fi Direct ---

    private fun startLanLayer() {
        val tag = NatBeamCrypto.deriveLanServiceTag(roomCode)
        val transport = DirectLanTransport(
            scope = viewModelScope,
            roomKey = roomKeyBytes,
            onConnected = { socket, _ ->
                val sid = "lan-\${UUID.randomUUID().toString().take(8)}"
                val session = PeerSession(
                    id = sid,
                    transport = TransportKind.DIRECT_LAN,
                    socket = socket,
                    candidateType = "host",
                    remoteIp = socket.inetAddress?.hostAddress,
                    remotePort = socket.port,
                    protocol = "TCP"
                )
                sessions[sid] = session
                socketToSessionId[socket] = sid
                sendHello(session)
            },
            onControl = { rawJson, socket ->
                val sid = socketToSessionId[socket] ?: return@DirectLanTransport
                val session = sessions[sid] ?: return@DirectLanTransport
                val json = runCatching { JSONObject(rawJson) }.getOrNull() ?: return@DirectLanTransport
                handleControlMessage(session, json)
            },
            onBinary = { bytes, socket ->
                val sid = socketToSessionId[socket] ?: return@DirectLanTransport
                val session = sessions[sid] ?: return@DirectLanTransport
                handleIncomingBinary(session, bytes, isPlainLan = true)
            },
            onResumeRequested = { rawJson, socket ->
                val sid = socketToSessionId[socket] ?: return@DirectLanTransport
                val session = sessions[sid] ?: return@DirectLanTransport
                if (!NatBeamProtocol.canProcessControl(session.verified, session.approved, "file:resume")) return@DirectLanTransport
                val json = runCatching { JSONObject(rawJson) }.getOrNull() ?: return@DirectLanTransport
                val id = json.optString("id", "")
                val offset = json.optLong("offset", 0L)
                val send = activeSends[id] ?: return@DirectLanTransport
                send.resumeOffset = offset.coerceAtLeast(0L)
            },
            onDisconnected = { socket ->
                val sid = socketToSessionId.remove(socket) ?: return@DirectLanTransport
                handleSessionDisconnected(sid)
            }
        )
        lanTransport = transport
        lanPort = runCatching { transport.startServer(NatBeamProtocol.WIFI_DIRECT_PORT) }.getOrDefault(0)
        if (lanPort > 0) {
            lanDiscovery.advertise(tag, instanceId.take(6), lanPort)
            lanDiscovery.discover(tag) { host, port ->
                if (blockedReason.isNotEmpty()) return@discover
                val alreadyConnected = sessions.values.any {
                    it.transport == TransportKind.DIRECT_LAN && it.remoteIp == host && it.remotePort == port
                }
                if (!alreadyConnected) {
                    transport.connect(host, port)
                }
            }
        }
    }

    private fun startWifiDirectIfEnabled() {
        wifiDirectManager?.stop()
        wifiDirectManager = null
        wifiDirectDevices = emptyList()
        _uiState.update { it.copy(wifiDirectPeers = emptyList()) }
        if (!_uiState.value.settings.wifiDirectEnabled) return
        val hasPerm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(appContext, Manifest.permission.NEARBY_WIFI_DEVICES) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            ContextCompat.checkSelfPermission(appContext, Manifest.permission.ACCESS_FINE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED
        }
        if (!hasPerm) return
        val mgr = WifiDirectManager(
            context = appContext,
            onGroupReady = { ownerHost, isGroupOwner ->
                val targetPort = if (lanPort > 0) lanPort else NatBeamProtocol.WIFI_DIRECT_PORT
                if (!isGroupOwner && ownerHost.isNotBlank()) {
                    lanTransport?.connect(ownerHost, targetPort)
                }
            },
            onPeersChanged = { devices ->
                wifiDirectDevices = devices
                val states = devices.map { dev ->
                    WifiDirectPeerState(
                        name = dev.deviceName?.takeIf { it.isNotBlank() } ?: "Android Device",
                        address = dev.deviceAddress.orEmpty()
                    )
                }.filter { it.address.isNotBlank() }
                _uiState.update { it.copy(wifiDirectPeers = states) }
            }
        )
        wifiDirectManager = mgr
        runCatching { mgr.start() }
    }

    fun connectWifiDirectPeer(address: String) {
        val mgr = wifiDirectManager ?: return
        val device = mgr.getDiscoveredDevice(wifiDirectDevices, address) ?: return
        mgr.connectToDevice(device)
        showNotice("Wi-Fi Direct", "Connecting to \${device.deviceName ?: "nearby device"}…", isError = false)
    }

    // --- Direct Handshake (NB1 / NB2) ---

    fun createDirectOffer() {
        viewModelScope.launch {
            _uiState.update { it.copy(directSignalStatus = "Gathering ICE candidates…") }
            val sessionId = "direct-\${UUID.randomUUID().toString().take(8)}"
            val pc = rtcManager.createPeerConnection(
                turn = _uiState.value.settings.turn,
                onDataChannel = { dc ->
                    sessions[sessionId]?.dc = dc
                    bindDataChannel(sessionId, dc)
                },
                onIceStateChanged = { state ->
                    if (state == PeerConnection.IceConnectionState.FAILED ||
                        state == PeerConnection.IceConnectionState.DISCONNECTED
                    ) {
                        handleSessionDisconnected(sessionId)
                        scheduleNetworkRecovery()
                    }
                }
            ) ?: run {
                _uiState.update { it.copy(directSignalStatus = "Failed to initialize WebRTC.") }
                return@launch
            }
            val dc = rtcManager.createOrderedDataChannel(pc) ?: run {
                rtcManager.closePeerConnection(pc)
                _uiState.update { it.copy(directSignalStatus = "Failed to open DataChannel.") }
                return@launch
            }
            sessions[sessionId] = PeerSession(id = sessionId, transport = TransportKind.WEBRTC, pc = pc, dc = dc)
            bindDataChannel(sessionId, dc)
            pendingDirectOfferPc = pc

            val sdp = rtcManager.createOfferAndWaitIce(pc, 15_000L)
            if (sdp != null) {
                val token = NatBeamProtocol.encodeDirectSignal("NB1", sdp)
                _uiState.update {
                    it.copy(
                        directSignalOut = token,
                        directSignalStatus = "Offer ready. Share this NB1 code or QR with Device 2."
                    )
                }
            } else {
                _uiState.update { it.copy(directSignalStatus = "Could not create offer.") }
            }
        }
    }

    fun applyDirectSignal(rawToken: String) {
        val decoded = NatBeamProtocol.decodeDirectSignal(rawToken)
        if (decoded == null) {
            _uiState.update { it.copy(directSignalStatus = "Invalid handshake code (expected NB1: or NB2:).") }
            return
        }
        val (kind, sdp) = decoded
        viewModelScope.launch {
            if (kind == "NB1") {
                isHostRole = false
                _uiState.update { it.copy(isHost = false, directSignalStatus = "Creating answer…") }
                val sessionId = "direct-ans-\${UUID.randomUUID().toString().take(8)}"
                val pc = rtcManager.createPeerConnection(
                    turn = _uiState.value.settings.turn,
                    onDataChannel = { dc ->
                        sessions[sessionId]?.dc = dc
                        bindDataChannel(sessionId, dc)
                    },
                    onIceStateChanged = { state ->
                        if (state == PeerConnection.IceConnectionState.FAILED ||
                            state == PeerConnection.IceConnectionState.DISCONNECTED
                        ) {
                            handleSessionDisconnected(sessionId)
                            scheduleNetworkRecovery()
                        }
                    }
                ) ?: run {
                    _uiState.update { it.copy(directSignalStatus = "Failed to initialize WebRTC.") }
                    return@launch
                }
                sessions[sessionId] = PeerSession(id = sessionId, transport = TransportKind.WEBRTC, pc = pc)
                val answerSdp = rtcManager.createAnswerAndWaitIce(pc, sdp, 15_000L)
                if (answerSdp != null) {
                    val token = NatBeamProtocol.encodeDirectSignal("NB2", answerSdp)
                    _uiState.update {
                        it.copy(
                            directSignalOut = token,
                            directSignalStatus = "Answer ready. Send this NB2 code back to Device 1."
                        )
                    }
                } else {
                    sessions.remove(sessionId)
                    rtcManager.closePeerConnection(pc)
                    _uiState.update { it.copy(directSignalStatus = "Failed to create answer.") }
                }
            } else {
                val pc = pendingDirectOfferPc
                if (pc == null) {
                    _uiState.update { it.copy(directSignalStatus = "Create an Offer (NB1) first before applying an Answer.") }
                    return@launch
                }
                val ok = rtcManager.setRemoteAnswer(pc, sdp)
                _uiState.update {
                    it.copy(
                        directSignalStatus = if (ok) "Answer applied. Connecting…" else "Could not apply answer SDP."
                    )
                }
                if (ok) pendingDirectOfferPc = null
            }
        }
    }

    // --- Control Messaging & Admission Gate ---

    private fun sendControl(session: PeerSession, payload: JSONObject): Boolean {
        return when (session.transport) {
            TransportKind.DIRECT_LAN, TransportKind.WIFI_DIRECT -> {
                val sock = session.socket ?: return false
                lanTransport?.sendFrame(sock, DirectLanTransport.TYPE_CONTROL, payload.toString().toByteArray(Charsets.UTF_8)) == true
            }
            TransportKind.WEBRTC -> {
                val dc = session.dc ?: return false
                val env = NatBeamCrypto.encryptControlEnvelope(roomKeyBytes, payload)
                rtcManager.sendText(dc, env)
            }
        }
    }

    private fun sendHello(session: PeerSession) {
        val hello = JSONObject()
            .put("kind", "hello")
            .put("instanceId", instanceId)
            .put("name", _uiState.value.settings.deviceName)
            .put("deviceType", "mobile")
            .put("os", "Android \${Build.VERSION.RELEASE}")
            .put("browser", "NATBeam Android")
            .put("isHost", isHostRole)
            .put("createdAt", createdAt)
            .put("issuedAt", System.currentTimeMillis())
            .put("challenge", session.localChallenge)
        if (isHostRole) hello.put("hostSignature", HostIdentityStore.sign(appContext, roomCode, hello))
        sendControl(session, hello)
    }

    private fun handleControlMessage(session: PeerSession, json: JSONObject) {
        val kind = json.optString("kind", "")
        if (kind.isBlank()) return
        val isHostAction = kind == "host:approved" || kind == "host:declined" || kind == "host:kicked"
        if (isHostAction) {
            val signature = json.optString("hostSignature", "")
            val issuedAt = json.optLong("issuedAt", 0L)
            if (isHostRole || !session.remoteIsHost || !session.verified ||
                json.optString("recipientInstanceId", "") != instanceId ||
                json.optString("recipientChallenge", "") != session.localChallenge ||
                kotlin.math.abs(System.currentTimeMillis() - issuedAt) > 120_000L ||
                signature.isBlank() || !HostIdentityStore.verify(hostPublicKeyParam, roomCode, json, signature)
            ) return
        } else if (!NatBeamProtocol.canProcessControl(session.verified, session.approved, kind)) return

        when (kind) {
            "hello" -> {
                val remoteIsHost = json.optBoolean("isHost", false)
                val signature = json.optString("hostSignature", "")
                if (remoteIsHost) {
                    val issuedAt = json.optLong("issuedAt", 0L)
                    if (isHostRole || signature.isBlank() ||
                        kotlin.math.abs(System.currentTimeMillis() - issuedAt) > 120_000L ||
                        !HostIdentityStore.verify(hostPublicKeyParam, roomCode, json, signature)
                    ) { closeSession(session.id); return }
                } else if (!isHostRole) { closeSession(session.id); return }
                session.remoteChallenge = json.optString("challenge", "")
                if (session.remoteChallenge.isBlank() || session.remoteChallenge.length > 128) { closeSession(session.id); return }

                val remoteInst = json.optString("instanceId", session.id)
                session.verified = true
                session.instanceId = remoteInst
                session.name = json.optString("name", "Remote device").take(40)
                session.deviceType = json.optString("deviceType", "desktop")
                session.os = json.optString("os", "")
                session.browser = json.optString("browser", "")
                session.remoteIsHost = remoteIsHost
                session.remoteCreatedAt = json.optLong("createdAt", 0L)

                // Deduplicate peer sessions by instanceId (prefer Direct LAN over WebRTC).
                deduplicatePeer(session)

                if (isHostRole && _uiState.value.settings.autoAccept) {
                    acceptPeer(session.id)
                } else {
                    publishPeers()
                }
            }
            "host:approved" -> {
                isHostRole = false
                session.name = json.optString("name", session.name).take(40)
                session.deviceType = json.optString("deviceType", session.deviceType)
                session.os = json.optString("os", session.os)
                session.browser = json.optString("browser", session.browser)
                session.remoteIsHost = true
                session.verified = true
                session.approved = true
                blockedReason = ""
                _uiState.update { it.copy(isHost = false, blockedReason = "") }
                refreshPeerStats(session)
                publishPeers()
            }
            "host:declined" -> {
                blockedReason = "declined"
                cancelTransfersForPeer(session.id)
                closeSession(session.id)
                _uiState.update { it.copy(blockedReason = "declined") }
            }
            "host:kicked" -> {
                blockedReason = "kicked"
                cancelTransfersForPeer(session.id)
                closeSession(session.id)
                _uiState.update { it.copy(blockedReason = "kicked") }
            }
            "note" -> {
                val text = json.optString("text", "").trim()
                if (text.isNotEmpty()) {
                    val note = SharedNoteState(
                        id = json.optString("id", UUID.randomUUID().toString()),
                        senderName = json.optString("senderName", session.name).take(40),
                        isSelf = false,
                        text = text,
                        sentAt = json.optLong("sentAt", System.currentTimeMillis())
                    )
                    _uiState.update { it.copy(notes = listOf(note) + it.notes.take(49)) }
                }
            }
            "file:offer" -> handleFileOffer(session, json)
            "file:accept" -> {
                activeSends[json.optString("id", "")]?.takeIf { it.peerId == session.id }?.acceptance?.complete(true)
            }
            "file:reject" -> {
                activeSends[json.optString("id", "")]?.takeIf { it.peerId == session.id }?.acceptance?.complete(false)
            }
            "file:done" -> handleFileDone(session, json)
            "file:verified" -> handleFileVerified(session, json)
            "file:cancel" -> handleFileCancel(session, json)
            "file:pause" -> {
                val id = json.optString("id", "")
                activeSends[id]?.takeIf { it.peerId == session.id }?.let { send ->
                    send.paused.set(true)
                    updateTransferRow(id) { it.copy(status = TransferStatus.PAUSED, detail = "Paused by peer") }
                }
            }
            "file:resume" -> {
                val id = json.optString("id", "")
                val offset = json.optLong("offset", -1L)
                activeSends[id]?.takeIf { it.peerId == session.id }?.let { send ->
                    if (offset >= 0L) send.resumeOffset = offset
                    send.paused.set(false)
                    updateTransferRow(id) { it.copy(status = TransferStatus.ACTIVE, detail = "Resuming…") }
                }
            }
        }
    }

    private fun deduplicatePeer(incoming: PeerSession) {
        val dup = sessions.values.firstOrNull {
            it.id != incoming.id && it.instanceId.isNotEmpty() && it.instanceId == incoming.instanceId
        } ?: return
        val incomingDirect = incoming.transport != TransportKind.WEBRTC
        val dupDirect = dup.transport != TransportKind.WEBRTC
        if (incomingDirect && !dupDirect) {
            closeSession(dup.id)
        } else if (!incomingDirect && dupDirect) {
            closeSession(incoming.id)
        }
    }

    fun acceptPeer(peerId: String) {
        val session = sessions[peerId] ?: return
        if (!isHostRole || !session.verified || session.instanceId.isBlank() || session.remoteChallenge.isBlank()) return
        val payload = JSONObject()
            .put("kind", "host:approved")
            .put("name", _uiState.value.settings.deviceName)
            .put("deviceType", "mobile")
            .put("os", "Android \${Build.VERSION.RELEASE}")
            .put("browser", "NATBeam Android")
            .put("issuedAt", System.currentTimeMillis())
            .put("recipientInstanceId", session.instanceId)
            .put("recipientChallenge", session.remoteChallenge)
            .put("hostSignature", "")
        payload.put("hostSignature", HostIdentityStore.sign(appContext, roomCode, payload))
        if (sendControl(session, payload)) {
            session.approved = true
            refreshPeerStats(session)
            publishPeers()
        }
    }

    fun declinePeer(peerId: String) {
        val session = sessions[peerId] ?: return
        if (isHostRole && session.verified && session.remoteChallenge.isNotBlank()) {
            val payload = JSONObject().put("kind", "host:declined")
                .put("issuedAt", System.currentTimeMillis())
                .put("recipientInstanceId", session.instanceId)
                .put("recipientChallenge", session.remoteChallenge)
                .put("hostSignature", "")
            payload.put("hostSignature", HostIdentityStore.sign(appContext, roomCode, payload))
            sendControl(session, payload)
        }
        cancelTransfersForPeer(peerId)
        closeSession(peerId)
    }

    fun kickPeer(peerId: String) {
        val session = sessions[peerId] ?: return
        cancelTransfersForPeer(peerId)
        if (isHostRole && session.verified && session.remoteChallenge.isNotBlank()) {
            val payload = JSONObject().put("kind", "host:kicked")
                .put("issuedAt", System.currentTimeMillis())
                .put("recipientInstanceId", session.instanceId)
                .put("recipientChallenge", session.remoteChallenge)
                .put("hostSignature", "")
            payload.put("hostSignature", HostIdentityStore.sign(appContext, roomCode, payload))
            sendControl(session, payload)
        }
        closeSession(peerId)
    }

    fun requestRejoin() {
        blockedReason = ""
        _uiState.update { it.copy(blockedReason = "") }
        reconnectTrackers()
        startLanLayer()
    }

    private fun refreshPeerStats(session: PeerSession) {
        if (!session.verified || !session.approved) return
        val pc = session.pc ?: return
        rtcManager.extractStats(pc) { stats ->
            session.candidateType = stats.candidateType
            session.remoteIp = stats.remoteIp
            session.remotePort = stats.remotePort
            session.protocol = stats.protocol
            session.rttMs = stats.rttMs
            publishPeers()
        }
    }

    private fun publishPeers() {
        val list = sessions.values.map { s ->
            PeerState(
                id = s.id,
                instanceId = s.instanceId,
                name = if (s.verified) s.name else "Connecting peer",
                deviceType = s.deviceType,
                os = if (s.verified && s.approved) s.os else "",
                browser = if (s.verified && s.approved) s.browser else "",
                transport = s.transport,
                candidateType = s.candidateType,
                remoteIp = if (s.verified && s.approved) s.remoteIp else null,
                remotePort = if (s.verified && s.approved) s.remotePort else null,
                protocol = if (s.verified && s.approved) s.protocol else null,
                rttMs = if (s.verified && s.approved) s.rttMs else null,
                verified = s.verified,
                admission = if (s.approved) PeerAdmission.APPROVED else PeerAdmission.PENDING,
                remoteIsHost = s.remoteIsHost
            )
        }
        _uiState.update { it.copy(peers = list) }
    }

    // --- Shared Clipboard ---

    fun sendNote(text: String): Boolean {
        val clean = text.trim()
        if (clean.isEmpty() || blockedReason.isNotEmpty()) return false
        val targets = sessions.values.filter { it.verified && it.approved }
        if (targets.isEmpty()) return false
        val noteId = UUID.randomUUID().toString()
        val now = System.currentTimeMillis()
        val payload = JSONObject()
            .put("kind", "note")
            .put("id", noteId)
            .put("senderName", _uiState.value.settings.deviceName)
            .put("text", clean)
            .put("sentAt", now)
        var sentAny = false
        targets.forEach { if (sendControl(it, payload)) sentAny = true }
        if (sentAny) {
            val note = SharedNoteState(noteId, "You", isSelf = true, text = clean, sentAt = now)
            _uiState.update { it.copy(notes = listOf(note) + it.notes.take(49)) }
        }
        return sentAny
    }

    // --- Streaming File Transfers ---

    fun sendFiles(uris: List<Uri>) {
        val targets = sessions.values.filter { it.verified && it.approved }
        if (targets.isEmpty() || blockedReason.isNotEmpty()) return
        val peer = targets.first()
        uris.forEach { uri -> launchFileSend(peer, uri) }
    }

    private fun launchFileSend(peer: PeerSession, uri: Uri) {
        val isLan = peer.transport != TransportKind.WEBRTC
        val chunkSize = if (isLan) NatBeamProtocol.LAN_CHUNK_BYTES else NatBeamProtocol.computeChunkSize(peer.maxMsgSize)
        val xferId = NatBeamCrypto.randomBytes(6).toHex()

        val send = ActiveSend(
            id = xferId,
            peerId = peer.id,
            uri = uri,
            name = "file.bin",
            size = 0L,
            mime = "application/octet-stream",
            chunkSize = chunkSize
        )
        activeSends[xferId] = send

        send.job = viewModelScope.launch(Dispatchers.IO) {
            val meta = queryFileMeta(uri)
            send.name = meta.name
            send.size = meta.size
            send.mime = meta.mime
            val updatedSend = send
            val totalChunks = NatBeamProtocol.computeTotalChunks(meta.size, chunkSize)

            val initial = TransferState(
                id = xferId,
                peerId = peer.id,
                name = meta.name,
                size = meta.size,
                mime = meta.mime,
                direction = TransferDirection.SEND,
                status = TransferStatus.STARTING,
                detail = "Starting stream · \${NatBeamProtocol.formatBytes(meta.size)}",
                canPauseResume = isLan,
                canCancel = true
            )
            addOrReplaceTransfer(initial)
            acquireWakeLock()

            // Zero-pause: emit file:offer immediately with empty sha256 plus both totalChunks and chunkSize.
            val offer = JSONObject()
                .put("kind", "file:offer")
                .put("id", xferId)
                .put("name", meta.name)
                .put("size", meta.size)
                .put("mime", meta.mime)
                .put("sha256", "")
                .put("totalChunks", totalChunks)
                .put("chunkSize", chunkSize)
                .put("senderName", _uiState.value.settings.deviceName)
            sendControl(peer, offer)
            val accepted = withTimeoutOrNull(120_000L) { updatedSend.acceptance.await() } ?: false
            if (!accepted || updatedSend.cancelled.get()) {
                activeSends.remove(xferId)
                updateTransferRow(xferId) {
                    it.copy(status = if (updatedSend.cancelled.get()) TransferStatus.CANCELLED else TransferStatus.FAILED,
                        detail = if (updatedSend.cancelled.get()) "Cancelled" else "Recipient declined or did not respond",
                        canPauseResume = false, canCancel = false)
                }
                stopServiceIfIdle()
                return@launch
            }

            val sha = NatBeamCrypto.newSha256()
            val startedAt = System.currentTimeMillis()
            var lastUiMs = 0L
            var lastNotifMs = 0L
            var chunkIndex = 0L
            var sentBytes = 0L

            try {
                var input = appContext.contentResolver.openInputStream(uri)
                    ?: throw IllegalStateException("Unable to open selected file")
                try {
                    val batch = mutableListOf<Pair<Long, ByteArray>>()
                    val readBuf = ByteArray(chunkSize)
                    while (!updatedSend.cancelled.get()) {
                        var didPause = false
                        while (updatedSend.paused.get() && !updatedSend.cancelled.get()) {
                            didPause = true
                            delay(120L)
                        }
                        if (updatedSend.cancelled.get()) break

                        // Real in-session rewind support over Direct LAN if receiver requested an earlier offset.
                        if (didPause && isLan) {
                            val reqOffset = updatedSend.resumeOffset
                            if (reqOffset in 0L until sentBytes) {
                                val aligned = NatBeamProtocol.computeResumeOffset(reqOffset, chunkSize)
                                runCatching { input.close() }
                                input = appContext.contentResolver.openInputStream(uri)
                                    ?: throw IllegalStateException("Unable to reopen file on resume")
                                sha.reset()
                                var skipped = 0L
                                val skipBuf = ByteArray(chunkSize)
                                while (skipped < aligned) {
                                    val want = minOf(skipBuf.size.toLong(), aligned - skipped).toInt()
                                    val n = input.read(skipBuf, 0, want)
                                    if (n <= 0) break
                                    sha.update(skipBuf, 0, n)
                                    skipped += n.toLong()
                                }
                                sentBytes = skipped
                                chunkIndex = skipped / chunkSize.toLong()
                                updatedSend.sentBytes.set(sentBytes)
                            }
                        }

                        val read = readFullyChunk(input, readBuf)
                        if (read <= 0) break
                        val slice = if (read == readBuf.size) readBuf.copyOf() else readBuf.copyOf(read)
                        sha.update(slice)
                        batch.add(chunkIndex to slice)
                        chunkIndex++

                        if (isLan) {
                            val (idx, plain) = batch.removeAt(0)
                            val sock = peer.socket ?: throw IllegalStateException("LAN socket closed")
                            val frame = NatBeamProtocol.packPlainLanChunk(xferId, idx, plain)
                            val ok = lanTransport?.sendFrame(sock, DirectLanTransport.TYPE_BINARY, frame) == true
                            if (!ok) throw IllegalStateException("LAN write failed")
                            sentBytes += plain.size
                        } else if (batch.size >= NatBeamProtocol.ENCRYPT_PIPELINE_DEPTH) {
                            sentBytes += flushWebRtcPipeline(peer, xferId, batch, updatedSend.cancelled)
                            batch.clear()
                        }

                        updatedSend.sentBytes.set(sentBytes)
                        val now = System.currentTimeMillis()
                        if (now - lastUiMs >= NatBeamProtocol.UI_THROTTLE_MS) {
                            lastUiMs = now
                            val pct = if (meta.size > 0) ((sentBytes * 100L) / meta.size).toInt().coerceIn(0, 100) else 0
                            val elapsedSec = ((now - startedAt).coerceAtLeast(1L)) / 1000.0
                            val speed = (sentBytes / elapsedSec).toLong()
                            val eta = NatBeamProtocol.formatEta((meta.size - sentBytes).coerceAtLeast(0L), speed)
                            val detail = "\${NatBeamProtocol.formatBytes(sentBytes)} / \${NatBeamProtocol.formatBytes(meta.size)} · \${NatBeamProtocol.formatSpeed(speed)} · ETA \$eta"
                            updateTransferRow(xferId) {
                                it.copy(
                                    transferredBytes = sentBytes,
                                    progressPct = pct,
                                    speedBps = speed,
                                    status = TransferStatus.ACTIVE,
                                    detail = detail
                                )
                            }
                            if (now - lastNotifMs >= NatBeamProtocol.NOTIF_THROTTLE_MS) {
                                lastNotifMs = now
                                TransferForegroundService.updateProgress(
                                    appContext,
                                    "Sending \${meta.name}",
                                    "\$pct% · \${NatBeamProtocol.formatSpeed(speed)} · ETA \$eta",
                                    pct
                                )
                            }
                        }
                    }

                    if (!isLan && batch.isNotEmpty() && !updatedSend.cancelled.get()) {
                        sentBytes += flushWebRtcPipeline(peer, xferId, batch, updatedSend.cancelled)
                        batch.clear()
                    }
                } finally {
                    runCatching { input.close() }
                }

                if (updatedSend.cancelled.get()) {
                    sendControl(peer, JSONObject().put("kind", "file:cancel").put("id", xferId))
                    updateTransferRow(xferId) {
                        it.copy(status = TransferStatus.CANCELLED, detail = "Cancelled", canPauseResume = false, canCancel = false)
                    }
                } else {
                    val digestHex = sha.digest().toHex()
                    sendControl(peer, JSONObject().put("kind", "file:done").put("id", xferId).put("sha256", digestHex))
                    updateTransferRow(xferId) {
                        it.copy(
                            transferredBytes = sentBytes,
                            progressPct = 100,
                            status = TransferStatus.VERIFYING,
                            detail = "Sent · awaiting SHA-256 confirmation…",
                            canPauseResume = false,
                            canCancel = false
                        )
                    }
                }
            } catch (e: Exception) {
                if (!updatedSend.cancelled.get()) {
                    updateTransferRow(xferId) {
                        it.copy(
                            status = TransferStatus.FAILED,
                            detail = e.message ?: "Transfer failed",
                            canPauseResume = false,
                            canCancel = false
                        )
                    }
                }
            } finally {
                activeSends.remove(xferId)
                stopServiceIfIdle()
            }
        }
    }

    private suspend fun flushWebRtcPipeline(
        peer: PeerSession,
        xferId: String,
        batch: List<Pair<Long, ByteArray>>,
        cancelled: AtomicBoolean
    ): Long = coroutineScope {
        val dc = peer.dc ?: throw IllegalStateException("DataChannel unavailable")
        val encrypted = batch.map { (idx, plain) ->
            async(Dispatchers.Default) {
                val iv = NatBeamCrypto.randomIv()
                val ct = NatBeamCrypto.encryptAesGcm(roomKeyBytes, iv, plain)
                Triple(idx, plain.size.toLong(), NatBeamProtocol.packChunk(xferId, idx, iv, ct))
            }
        }.awaitAll().sortedBy { it.first }

        var bytesSent = 0L
        for ((_, plainSize, packet) in encrypted) {
            if (cancelled.get()) break
            val ok = rtcManager.sendBinaryWithBackpressure(dc, packet) { cancelled.get() }
            if (!ok) throw IllegalStateException("DataChannel send interrupted")
            bytesSent += plainSize
        }
        bytesSent
    }

    private fun handleFileOffer(session: PeerSession, json: JSONObject) {
        val id = json.optString("id", "")
        val size = json.optLong("size", -1L)
        val rawTotal = json.optLong("totalChunks", -1L)
        val chunkSize = json.optInt("chunkSize", 0)
        val valid = id.length in 1..64 && size in 0L..(2L * 1024L * 1024L * 1024L) &&
            chunkSize in 8 * 1024..NatBeamProtocol.LAN_CHUNK_BYTES &&
            rawTotal in 0L..32768L && rawTotal == NatBeamProtocol.computeTotalChunks(size, chunkSize).toLong()
        if (!valid || activeReceives.size >= 8 || activeReceives.containsKey(id)) {
            sendControl(session, JSONObject().put("kind", "file:reject").put("id", id).put("reason", "Invalid or excessive transfer metadata"))
            return
        }
        val name = NatBeamProtocol.sanitizeFileName(json.optString("name", "file.bin"))
        val mime = json.optString("mime", "application/octet-stream").take(128)
        val recv = ActiveReceive(
            id = id,
            peerId = session.id,
            name = name,
            size = size,
            mime = mime,
            chunkSize = chunkSize,
            totalChunks = rawTotal,
            tempFile = null,
            expectedSha256 = "",
            doneReceived = false,
            accepted = false
        )
        activeReceives[id] = recv
        viewModelScope.launch {
            delay(120_000L)
            if (activeReceives[id]?.accepted == false) rejectIncomingFile(id)
        }
        addOrReplaceTransfer(
            TransferState(
                id = id,
                peerId = session.id,
                name = name,
                size = size,
                mime = mime,
                direction = TransferDirection.RECEIVE,
                status = TransferStatus.OFFERED,
                detail = "Incoming file · \${NatBeamProtocol.formatBytes(size)} · Accept to save in Downloads/NATBeam",
                canPauseResume = false,
                canCancel = false,
                canAccept = true,
                canReject = true
            )
        )
    }

    fun acceptIncomingFile(id: String) {
        val recv = activeReceives[id] ?: return
        if (recv.accepted) return
        val peer = sessions[recv.peerId] ?: return
        val tempFile = runCatching { tempStorage.createOrOpenTempFile(id) }.getOrElse {
            showNotice("Cannot receive file", it.message ?: "Temporary storage is unavailable.", isError = true)
            return
        }
        if (recv.size == 0L && !tempFile.exists()) runCatching { tempFile.createNewFile() }
        recv.tempFile = tempFile
        recv.accepted = true
        addOrReplaceTransfer(
            TransferState(
                id = recv.id, peerId = recv.peerId, name = recv.name, size = recv.size, mime = recv.mime,
                direction = TransferDirection.RECEIVE, status = TransferStatus.STARTING,
                detail = "Accepted · waiting for sender", canPauseResume = false, canCancel = true
            )
        )
        acquireWakeLock()
        sendControl(peer, JSONObject().put("kind", "file:accept").put("id", id))
        if (recv.doneReceived && isReceiveComplete(recv)) tryFinalizeReceive(recv)
    }

    fun rejectIncomingFile(id: String) {
        val recv = activeReceives.remove(id) ?: return
        sessions[recv.peerId]?.let { sendControl(it, JSONObject().put("kind", "file:reject").put("id", id).put("reason", "Recipient declined")) }
        recv.tempFile?.let { tempStorage.deleteTempFile(recv.id) }
        updateTransferRow(id) { it.copy(status = TransferStatus.CANCELLED, detail = "Declined", canAccept = false, canReject = false, canCancel = false) }
        stopServiceIfIdle()
    }

    private fun isReceiveComplete(recv: ActiveReceive): Boolean {
        if (!recv.doneReceived) return false
        if (recv.totalChunks == 0L) return recv.size == 0L
        return recv.receivedChunks.cardinality().toLong() >= recv.totalChunks && recv.receivedBytes >= recv.size
    }

    private fun handleIncomingBinary(session: PeerSession, bytes: ByteArray, isPlainLan: Boolean) {
        if (!NatBeamProtocol.canProcessBinary(session.verified, session.approved)) return
        val id: String
        val idx: Long
        val plain: ByteArray
        if (isPlainLan) {
            val unpacked = runCatching { NatBeamProtocol.unpackPlainLanChunk(bytes) }.getOrNull() ?: return
            id = unpacked.id
            idx = unpacked.index
            plain = unpacked.data
        } else {
            val unpacked = runCatching { NatBeamProtocol.unpackChunk(bytes) }.getOrNull() ?: return
            id = unpacked.id
            idx = unpacked.index
            plain = runCatching { NatBeamCrypto.decryptAesGcm(roomKeyBytes, unpacked.iv, unpacked.ct) }.getOrNull()
                ?: return
        }

        val recv = activeReceives[id] ?: return
        if (!recv.accepted || recv.tempFile == null) return
        writeReceivedChunk(recv, idx, plain)
    }

    private fun writeReceivedChunk(recv: ActiveReceive, index: Long, data: ByteArray) {
        synchronized(recv) {
            if (!recv.accepted || index < 0L || index >= recv.totalChunks || recv.receivedChunks.get(index.toInt())) return
            val expected = minOf(recv.chunkSize.toLong(), recv.size - index * recv.chunkSize.toLong()).toInt()
            if (data.size != expected) return
            val file = recv.tempFile ?: return
            val offset = index * recv.chunkSize.toLong()
            runCatching { tempStorage.writeChunkAtOffset(file, offset, data) }.onFailure { return }

            if (!recv.receivedChunks.get(index.toInt())) {
                recv.receivedChunks.set(index.toInt())
                recv.receivedBytes += data.size.toLong()
            }

            val now = System.currentTimeMillis()
            if (now - recv.lastUiMs >= NatBeamProtocol.UI_THROTTLE_MS || recv.receivedBytes >= recv.size) {
                recv.lastUiMs = now
                val pct = if (recv.size > 0) ((recv.receivedBytes * 100L) / recv.size).toInt().coerceIn(0, 100) else 100
                val elapsedSec = ((now - recv.startMs).coerceAtLeast(1L)) / 1000.0
                val speed = (recv.receivedBytes / elapsedSec).toLong()
                val eta = NatBeamProtocol.formatEta((recv.size - recv.receivedBytes).coerceAtLeast(0L), speed)
                val detail = "\${NatBeamProtocol.formatBytes(recv.receivedBytes)} / \${NatBeamProtocol.formatBytes(recv.size)} · \${NatBeamProtocol.formatSpeed(speed)} · ETA \$eta"
                updateTransferRow(recv.id) {
                    it.copy(
                        transferredBytes = recv.receivedBytes,
                        progressPct = pct,
                        speedBps = speed,
                        status = TransferStatus.ACTIVE,
                        detail = detail
                    )
                }
                if (now - recv.lastNotifMs >= NatBeamProtocol.NOTIF_THROTTLE_MS) {
                    recv.lastNotifMs = now
                    TransferForegroundService.updateProgress(
                        appContext,
                        "Receiving \${recv.name}",
                        "\$pct% · \${NatBeamProtocol.formatSpeed(speed)} · ETA \$eta",
                        pct
                    )
                }
            }

            if (isReceiveComplete(recv)) {
                tryFinalizeReceive(recv)
            }
        }
    }

    private fun handleFileDone(session: PeerSession, json: JSONObject) {
        val id = json.optString("id", "").ifBlank { return }
        val recv = activeReceives[id] ?: return
        if (recv.peerId != session.id || !recv.accepted) return
        val digest = json.optString("sha256", "").lowercase()
        if (!NatBeamProtocol.isValidSha256Hex(digest)) {
            cancelTransfer(id)
            return
        }
        synchronized(recv) {
            recv.expectedSha256 = digest
            recv.doneReceived = true
            if (isReceiveComplete(recv)) tryFinalizeReceive(recv)
        }
    }

    private fun tryFinalizeReceive(recv: ActiveReceive) {
        if (!recv.accepted || recv.tempFile == null || recv.exportStarted) return
        recv.exportStarted = true
        val useSha = recv.expectedSha256.isNotBlank()
        val verifyMode = if (useSha) "sha256" else "gcm"
        updateTransferRow(recv.id) {
            it.copy(
                progressPct = 100,
                status = TransferStatus.VERIFYING,
                detail = if (useSha) "Verifying SHA-256…" else "Finalizing AES-GCM file…",
                canPauseResume = false,
                canCancel = false
            )
        }
        viewModelScope.launch(Dispatchers.IO) {
            val savedUri = tempStorage.verifyAndExportAtomically(
                transferId = recv.id,
                displayName = recv.name,
                mimeType = recv.mime,
                expectedSha256 = recv.expectedSha256
            )
            activeReceives.remove(recv.id)
            if (savedUri != null) {
                sessions[recv.peerId]?.let { peer ->
                    sendControl(
                        peer,
                        JSONObject()
                            .put("kind", "file:verified")
                            .put("id", recv.id)
                            .put("verified", true)
                            .put("mode", verifyMode)
                    )
                }
                updateTransferRow(recv.id) {
                    it.copy(
                        progressPct = 100,
                        status = TransferStatus.SAVED,
                        savedUri = savedUri.toString(),
                        detail = if (useSha) "Saved to Downloads/NATBeam · SHA-256 verified" else "Saved to Downloads/NATBeam · Verified (AES-GCM)",
                        canPauseResume = false,
                        canCancel = false
                    )
                }
            } else {
                sessions[recv.peerId]?.let { peer ->
                    sendControl(
                        peer,
                        JSONObject()
                            .put("kind", "file:verified")
                            .put("id", recv.id)
                            .put("verified", false)
                            .put("mode", verifyMode)
                    )
                }
                updateTransferRow(recv.id) {
                    it.copy(
                        status = TransferStatus.HASH_MISMATCH,
                        detail = "SHA-256 mismatch — temporary file discarded",
                        canPauseResume = false,
                        canCancel = false
                    )
                }
            }
            stopServiceIfIdle()
        }
    }

    private fun handleFileVerified(session: PeerSession, json: JSONObject) {
        val id = json.optString("id", "")
        // The sender job is removed after file:done is sent. Authenticate the
        // delayed verification acknowledgement against the persistent transfer row.
        val transfer = _uiState.value.transfers.firstOrNull { it.id == id } ?: return
        if (transfer.peerId != session.id || transfer.direction != TransferDirection.SEND) return
        val ok = json.optBoolean("verified", false)
        val mode = json.optString("mode", "sha256")
        updateTransferRow(id) {
            if (!ok) {
                it.copy(
                    progressPct = 100,
                    status = TransferStatus.HASH_MISMATCH,
                    detail = "Receiver reported SHA-256 mismatch",
                    canPauseResume = false,
                    canCancel = false
                )
            } else {
                it.copy(
                    progressPct = 100,
                    status = if (mode == "gcm") TransferStatus.VERIFIED_GCM else TransferStatus.VERIFIED,
                    detail = if (mode == "gcm") "Delivered & verified (AES-GCM)" else "Delivered & SHA-256 verified",
                    canPauseResume = false,
                    canCancel = false
                )
            }
        }
    }

    private fun handleFileCancel(session: PeerSession, json: JSONObject) {
        val id = json.optString("id", "")
        val send = activeSends[id]
        val receive = activeReceives[id]
        if (send?.peerId != session.id && receive?.peerId != session.id) return
        if (send?.peerId == session.id) {
            activeSends.remove(id)
            send.cancelled.set(true)
            send.acceptance.complete(false)
            send.job?.cancel()
        }
        if (receive?.peerId == session.id) {
            activeReceives.remove(id)
            receive.tempFile?.let { tempStorage.deleteTempFile(receive.id) }
        }
        earlyChunks.remove(id)
        updateTransferRow(id) {
            it.copy(status = TransferStatus.CANCELLED, detail = "Cancelled by peer", canPauseResume = false, canCancel = false,
                canAccept = false, canReject = false)
        }
        stopServiceIfIdle()
    }

    fun togglePauseResume(transferId: String) {
        val send = activeSends[transferId]
        if (send != null) {
            val peer = sessions[send.peerId]
            val nextPaused = !send.paused.get()
            send.paused.set(nextPaused)
            if (peer != null) {
                sendControl(
                    peer,
                    JSONObject()
                        .put("kind", if (nextPaused) "file:pause" else "file:resume")
                        .put("id", transferId)
                        .put("offset", send.sentBytes.get())
                )
            }
            updateTransferRow(transferId) {
                it.copy(
                    status = if (nextPaused) TransferStatus.PAUSED else TransferStatus.ACTIVE,
                    detail = if (nextPaused) "Paused" else "Resuming…"
                )
            }
            return
        }
        val recv = activeReceives[transferId]
        if (recv != null) {
            val peer = sessions[recv.peerId] ?: return
            val row = _uiState.value.transfers.firstOrNull { it.id == transferId } ?: return
            val currentlyPaused = row.status == TransferStatus.PAUSED
            val nextPaused = !currentlyPaused
            sendControl(
                peer,
                JSONObject()
                    .put("kind", if (nextPaused) "file:pause" else "file:resume")
                    .put("id", transferId)
                    .put("offset", NatBeamProtocol.computeResumeOffset(recv.receivedBytes, recv.chunkSize))
            )
            updateTransferRow(transferId) {
                it.copy(
                    status = if (nextPaused) TransferStatus.PAUSED else TransferStatus.ACTIVE,
                    detail = if (nextPaused) "Paused" else "Resuming…"
                )
            }
        }
    }

    fun cancelTransfer(transferId: String) {
        activeSends.remove(transferId)?.let { send ->
            send.acceptance.complete(false)
            send.cancelled.set(true)
            send.job?.cancel()
            sessions[send.peerId]?.let { sendControl(it, JSONObject().put("kind", "file:cancel").put("id", transferId)) }
        }
        activeReceives.remove(transferId)?.let { recv ->
            recv.tempFile?.let { tempStorage.deleteTempFile(recv.id) }
            sessions[recv.peerId]?.let { sendControl(it, JSONObject().put("kind", "file:cancel").put("id", transferId)) }
        }
        earlyChunks.remove(transferId)
        updateTransferRow(transferId) {
            it.copy(status = TransferStatus.CANCELLED, detail = "Cancelled", canPauseResume = false, canCancel = false)
        }
        stopServiceIfIdle()
    }

    fun cancelAllActiveTransfers() {
        (activeSends.keys.toList() + activeReceives.keys.toList()).distinct().forEach { cancelTransfer(it) }
    }

    private fun cancelTransfersForPeer(peerId: String) {
        activeSends.values.filter { it.peerId == peerId }.map { it.id }.forEach { cancelTransfer(it) }
        activeReceives.values.filter { it.peerId == peerId }.map { it.id }.forEach { cancelTransfer(it) }
    }

    // --- Settings & Cache ---

    fun saveSettings(next: AppSettings, reconnect: Boolean) {
        val prev = _uiState.value.settings
        settingsStore.saveSettings(next)
        _uiState.update { it.copy(settings = next) }
        if (next.wifiDirectEnabled != prev.wifiDirectEnabled) {
            startWifiDirectIfEnabled()
        }
        if (reconnect) {
            reconnectTrackers()
        }
    }

    fun clearCache() {
        tempStorage.cleanupStaleFiles()
        settingsStore.clearFeedCache()
        feedTrackers = emptyList()
        feedUpdatedAt = 0L
        _uiState.update { it.copy(feedUpdatedAt = 0L) }
    }

    fun dismissNotice() {
        _uiState.update { it.copy(noticeTitle = "", noticeMessage = "", noticeIsError = false) }
    }

    private fun showNotice(title: String, message: String, isError: Boolean) {
        _uiState.update { it.copy(noticeTitle = title, noticeMessage = message, noticeIsError = isError) }
    }

    // --- Utilities & Cleanup ---

    private fun addOrReplaceTransfer(item: TransferState) {
        _uiState.update { state ->
            val rest = state.transfers.filterNot { it.id == item.id }
            state.copy(transfers = listOf(item) + rest)
        }
    }

    private fun updateTransferRow(id: String, transform: (TransferState) -> TransferState) {
        _uiState.update { state ->
            state.copy(transfers = state.transfers.map { if (it.id == id) transform(it) else it })
        }
    }

    private data class FileMeta(val name: String, val size: Long, val mime: String)

    private fun queryFileMeta(uri: Uri): FileMeta {
        var name = "file.bin"
        var size = 0L
        appContext.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIdx >= 0) name = cursor.getString(nameIdx) ?: name
                if (sizeIdx >= 0) size = cursor.getLong(sizeIdx)
            }
        }
        val mime = appContext.contentResolver.getType(uri) ?: "application/octet-stream"
        return FileMeta(NatBeamProtocol.sanitizeFileName(name), size.coerceAtLeast(0L), mime)
    }

    private fun readFullyChunk(input: java.io.InputStream, buf: ByteArray): Int {
        var total = 0
        while (total < buf.size) {
            val n = input.read(buf, total, buf.size - total)
            if (n <= 0) break
            total += n
        }
        return total
    }

    private fun acquireWakeLock() {
        runCatching {
            if (!wakeLock.isHeld) wakeLock.acquire(30L * 60L * 1000L)
        }
    }

    private fun stopServiceIfIdle() {
        if (activeSends.isEmpty() && activeReceives.isEmpty()) {
            TransferForegroundService.stop(appContext)
            runCatching { if (wakeLock.isHeld) wakeLock.release() }
        }
    }

    private fun registerConnectivityMonitor() {
        observedNetwork = connectivityManager.activeNetwork
        val currentCaps = connectivityManager.getNetworkCapabilities(observedNetwork)
        val offlineNow = currentCaps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) != true
        _uiState.update { it.copy(isOffline = offlineNow) }

        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                val wasOffline = _uiState.value.isOffline
                val changedNetwork = observedNetwork != null && observedNetwork != network
                observedNetwork = network
                _uiState.update { it.copy(isOffline = false) }
                if (wasOffline || changedNetwork) scheduleNetworkRecovery()
            }

            override fun onLost(network: Network) {
                if (observedNetwork == network) observedNetwork = null
                val caps = connectivityManager.getNetworkCapabilities(connectivityManager.activeNetwork)
                val stillOnline = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
                _uiState.update { it.copy(isOffline = !stillOnline) }
            }
        }
        networkCallback = cb
        runCatching { connectivityManager.registerDefaultNetworkCallback(cb) }
    }

    private fun closeSession(sessionId: String) {
        val session = sessions.remove(sessionId) ?: return
        session.socket?.let {
            socketToSessionId.remove(it)
            lanTransport?.closeSocket(it)
        }
        session.dc?.let { runCatching { it.close() } }
        session.pc?.let { rtcManager.closePeerConnection(it) }
        publishPeers()
    }

    private fun handleSessionDisconnected(sessionId: String) {
        cancelTransfersForPeer(sessionId)
        closeSession(sessionId)
    }

    private fun scheduleNetworkRecovery() {
        if (recoveryJob?.isActive == true || blockedReason.isNotEmpty()) return
        recoveryJob = viewModelScope.launch {
            delay(2_500L)
            if (blockedReason.isNotEmpty()) return@launch
            sessions.values.filter { it.transport == TransportKind.WEBRTC }.map { it.id }.forEach { handleSessionDisconnected(it) }
            pendingOffers.values.forEach { (pc, _) -> rtcManager.closePeerConnection(pc) }
            pendingOffers.clear()
            reconnectTrackers()
            lanDiscovery.stopAll()
            lanTransport?.close()
            lanTransport = null
            startLanLayer()
        }
    }

    private fun tearDownTransports() {
        recoveryJob?.cancel()
        recoveryJob = null
        cancelAllActiveTransfers()
        trackerSockets.values.forEach { runCatching { it.close(1000, "room change") } }
        trackerSockets.clear()
        pendingOffers.values.forEach { (pc, _) -> rtcManager.closePeerConnection(pc) }
        pendingOffers.clear()
        pendingDirectOfferPc?.let { rtcManager.closePeerConnection(it) }
        pendingDirectOfferPc = null
        sessions.keys.toList().forEach { closeSession(it) }
        lanDiscovery.stopAll()
        lanTransport?.close()
        lanTransport = null
        wifiDirectManager?.stop()
        wifiDirectManager = null
    }

    override fun onCleared() {
        TransferForegroundService.onCancelRequested = null
        networkCallback?.let { runCatching { connectivityManager.unregisterNetworkCallback(it) } }
        tearDownTransports()
        tempStorage.cleanupStaleFiles()
        rtcManager.dispose()
        super.onCleared()
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/ui/NatBeamScreen.kt',
    category: 'ui',
    summary: 'Compose Material 3 UI matching the rendered web preview 1:1 — pairing bar, dashed drop zone, transfers, clipboard, peers, trackers, NB1/NB2, QR, settings sheet',
    content: `package com.natbeam.app.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Send
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.natbeam.app.model.AppSettings
import com.natbeam.app.model.NatBeamUiState
import com.natbeam.app.model.PeerAdmission
import com.natbeam.app.model.PeerState
import com.natbeam.app.model.SharedNoteState
import com.natbeam.app.model.TrackerState
import com.natbeam.app.model.TrackerStatus
import com.natbeam.app.model.TransferState
import com.natbeam.app.model.TransferStatus
import com.natbeam.app.model.TurnSettings
import com.natbeam.app.model.WifiDirectPeerState
import com.natbeam.app.protocol.NatBeamProtocol
import kotlinx.coroutines.delay
import java.text.DateFormat
import java.util.Date

private data class QrModalData(
    val title: String,
    val subtitle: String,
    val payload: String,
    val sasLabel: String = "",
    val copyLabel: String = "Copy Invite Link"
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NatBeamScreen(
    state: NatBeamUiState,
    inviteUrl: String,
    onPickFiles: () -> Unit,
    onSendQueuedShares: () -> Unit,
    onClearQueuedShares: () -> Unit,
    onOpenSavedUri: (String) -> Unit,
    onJoinRoom: (String) -> String?,
    onQrScanned: (String) -> Unit,
    onAcceptPeer: (String) -> Unit,
    onDeclinePeer: (String) -> Unit,
    onKickPeer: (String) -> Unit,
    onRequestRejoin: () -> Unit,
    onSendNote: (String) -> Boolean,
    onTogglePauseResume: (String) -> Unit,
    onCancelTransfer: (String) -> Unit,
    onAcceptIncomingFile: (String) -> Unit,
    onRejectIncomingFile: (String) -> Unit,
    onRetryTrackers: () -> Unit,
    onSyncFeed: () -> Unit,
    onAddTracker: (String) -> String?,
    onRemoveTracker: (String) -> Unit,
    onCreateDirectOffer: () -> Unit,
    onApplyDirectSignal: (String) -> Unit,
    onSaveSettings: (AppSettings, Boolean) -> Unit,
    onClearCache: () -> Unit,
    onConnectWifiDirectPeer: (String) -> Unit,
    onDismissNotice: () -> Unit
) {
    val clipboard = LocalClipboardManager.current
    var qrModal by remember { mutableStateOf<QrModalData?>(null) }
    var showScanner by remember { mutableStateOf(false) }
    var showSettings by remember { mutableStateOf(false) }

    val approvedCount = state.peers.count { it.verified && it.admission == PeerAdmission.APPROVED }
    val hasPendingGuest = state.peers.any { it.verified && it.admission == PeerAdmission.PENDING }
    val canSend = approvedCount > 0 && state.blockedReason.isEmpty()

    Scaffold(
        containerColor = NatBeamColors.CanvasBg,
        topBar = {
            Surface(
                color = NatBeamColors.SurfaceWhite,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.statusBarsPadding()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "NATBeam",
                            fontSize = 19.sp,
                            fontWeight = FontWeight.ExtraBold,
                            letterSpacing = (-0.4).sp,
                            color = NatBeamColors.InkDark
                        )
                        OutlinedButton(
                            onClick = { showSettings = true },
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = NatBeamColors.SurfaceWhite,
                                contentColor = NatBeamColors.InkDark
                            ),
                            modifier = Modifier.height(40.dp)
                        ) {
                            Icon(
                                Icons.Outlined.Settings,
                                contentDescription = null,
                                tint = NatBeamColors.InkSecondary,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(Modifier.width(7.dp))
                            Text("Settings", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    HorizontalDivider(color = NatBeamColors.LineBorder, thickness = 1.dp)
                }
            }
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 16.dp)
                .navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Zero-account encrypted P2P · AES-256-GCM + SHA-256",
                    fontSize = 12.sp,
                    color = NatBeamColors.InkSecondary,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = "\$approvedCount connected",
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                    color = NatBeamColors.InkSubtle
                )
            }

            if (state.isOffline) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = NatBeamColors.WarnSoft,
                    border = BorderStroke(1.dp, NatBeamColors.WarnBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Icon(
                            Icons.Outlined.WifiOff,
                            contentDescription = null,
                            tint = NatBeamColors.WarnAmber,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = "Offline mode. Reconnect to Wi-Fi or mobile data, or use Direct handshake.",
                            fontSize = 12.sp,
                            color = NatBeamColors.WarnInk,
                            lineHeight = 17.sp
                        )
                    }
                }
            }

            if (state.noticeMessage.isNotBlank()) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = if (state.noticeIsError) NatBeamColors.BadSoft else NatBeamColors.BrandBlueSoft,
                    border = BorderStroke(
                        1.dp,
                        if (state.noticeIsError) NatBeamColors.BadBorder else NatBeamColors.BrandBorder
                    ),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(start = 14.dp, top = 8.dp, bottom = 8.dp, end = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (state.noticeTitle.isNotBlank()) "\${state.noticeTitle}: \${state.noticeMessage}" else state.noticeMessage,
                            fontSize = 12.sp,
                            color = if (state.noticeIsError) NatBeamColors.BadRed else NatBeamColors.InkDark,
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(onClick = onDismissNotice, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Outlined.Close, contentDescription = "Dismiss", modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            if (state.blockedReason.isNotEmpty()) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = NatBeamColors.WarnSoft,
                    border = BorderStroke(1.dp, NatBeamColors.WarnBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = if (state.blockedReason == "kicked") {
                                "Disconnected by host. Send a new request and wait for host approval to rejoin."
                            } else {
                                "Join request declined. The host declined access to this room."
                            },
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = NatBeamColors.WarnInk,
                            lineHeight = 17.sp
                        )
                        OutlinedButton(
                            onClick = onRequestRejoin,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NatBeamColors.WarnAmber.copy(alpha = 0.45f)),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = Color.White,
                                contentColor = NatBeamColors.WarnInk
                            ),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            modifier = Modifier.height(36.dp)
                        ) {
                            Text("Request to join again", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            PairingCard(
                roomCode = state.roomCode,
                sasWords = state.sasWords,
                isHost = state.isHost,
                inviteUrl = inviteUrl,
                onCopyLink = { clipboard.setText(AnnotatedString(inviteUrl)) },
                onShowQr = {
                    qrModal = QrModalData(
                        title = "Scan to join",
                        subtitle = "Room \${state.roomCode} · Opens HTTPS invite link",
                        payload = inviteUrl,
                        sasLabel = "Verify: \${state.sasWords}",
                        copyLabel = "Copy Invite Link"
                    )
                },
                onScanQr = { showScanner = true },
                onJoinRoom = onJoinRoom
            )

            SendFilesCard(
                canSend = canSend,
                isHost = state.isHost,
                hasPendingGuest = hasPendingGuest,
                queuedCount = state.queuedShares.size,
                onPickFiles = onPickFiles,
                onSendQueued = onSendQueuedShares,
                onClearQueued = onClearQueuedShares
            )

            TransfersCard(
                transfers = state.transfers,
                onOpenSavedUri = onOpenSavedUri,
                onTogglePauseResume = onTogglePauseResume,
                onCancelTransfer = onCancelTransfer,
                onAcceptIncomingFile = onAcceptIncomingFile,
                onRejectIncomingFile = onRejectIncomingFile
            )

            SharedClipboardCard(
                canSend = canSend,
                isHost = state.isHost,
                hasPendingGuest = hasPendingGuest,
                notes = state.notes,
                onSendNote = onSendNote,
                onCopyNote = { clipboard.setText(AnnotatedString(it)) }
            )

            PeersCard(
                peers = state.peers,
                wifiDirectPeers = if (state.settings.wifiDirectEnabled) state.wifiDirectPeers else emptyList(),
                isHost = state.isHost,
                blockedReason = state.blockedReason,
                onAcceptPeer = onAcceptPeer,
                onDeclinePeer = onDeclinePeer,
                onKickPeer = onKickPeer,
                onConnectWifiDirectPeer = onConnectWifiDirectPeer
            )

            TrackersCard(
                trackers = state.trackers,
                feedUpdatedAt = state.feedUpdatedAt,
                onRetry = onRetryTrackers,
                onSyncFeed = onSyncFeed,
                onAddTracker = onAddTracker,
                onRemoveTracker = onRemoveTracker
            )

            DirectHandshakeCard(
                signalOut = state.directSignalOut,
                signalStatus = state.directSignalStatus,
                onCreateOffer = onCreateDirectOffer,
                onApplySignal = onApplyDirectSignal,
                onCopyCode = { clipboard.setText(AnnotatedString(it)) },
                onShowSignalQr = { token ->
                    val isAnswer = token.startsWith("NB2:")
                    qrModal = QrModalData(
                        title = if (isAnswer) "Answer QR Code" else "Offer QR Code",
                        subtitle = if (isAnswer) {
                            "Scan on Device 1 to finish pairing"
                        } else {
                            "Scan on Device 2 to create an answer"
                        },
                        payload = token,
                        copyLabel = "Copy Code"
                    )
                }
            )
        }
    }

    qrModal?.let { modal ->
        QrCodeDialog(
            data = modal,
            onCopy = { clipboard.setText(AnnotatedString(modal.payload)) },
            onDismiss = { qrModal = null }
        )
    }

    if (showScanner) {
        Dialog(
            onDismissRequest = { showScanner = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            QrScannerScreen(
                onQrScanned = { text ->
                    showScanner = false
                    onQrScanned(text)
                },
                onClose = { showScanner = false }
            )
        }
    }

    if (showSettings) {
        SettingsBottomSheet(
            settings = state.settings,
            onSave = { next, reconnect ->
                onSaveSettings(next, reconnect)
                showSettings = false
            },
            onClearCache = onClearCache,
            onDismiss = { showSettings = false }
        )
    }
}

@Composable
private fun NatBeamCard(content: @Composable () -> Unit) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = NatBeamColors.SurfaceWhite,
        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(18.dp)) {
            content()
        }
    }
}

@Composable
private fun PairingCard(
    roomCode: String,
    sasWords: String,
    isHost: Boolean,
    inviteUrl: String,
    onCopyLink: () -> Unit,
    onShowQr: () -> Unit,
    onScanQr: () -> Unit,
    onJoinRoom: (String) -> String?
) {
    var roomCopied by remember { mutableStateOf(false) }
    var linkCopied by remember { mutableStateOf(false) }
    var joinOpen by remember { mutableStateOf(false) }
    var joinInput by remember { mutableStateOf("") }
    var joinError by remember { mutableStateOf("") }

    LaunchedEffect(roomCopied) {
        if (roomCopied) {
            delay(1500)
            roomCopied = false
        }
    }
    LaunchedEffect(linkCopied) {
        if (linkCopied) {
            delay(1600)
            linkCopied = false
        }
    }

    NatBeamCard {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("AES-256-GCM", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkSecondary)
            Text("·", fontSize = 12.sp, color = NatBeamColors.InkSubtle)
            Text(
                "Verify: \$sasWords",
                fontSize = 12.sp,
                fontFamily = FontFamily.Monospace,
                color = NatBeamColors.InkSecondary
            )
            Text("·", fontSize = 12.sp, color = NatBeamColors.InkSubtle)
            Text(
                if (isHost) "Host" else "Guest",
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                color = NatBeamColors.InkSecondary
            )
        }

        Spacer(Modifier.height(12.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = NatBeamColors.CanvasBg,
                border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                modifier = Modifier
                    .weight(1f)
                    .height(46.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(enabled = inviteUrl.isNotBlank()) {
                        onCopyLink()
                        roomCopied = true
                    }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 14.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = if (roomCopied) "Link copied" else roomCode.ifBlank { "—" },
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        letterSpacing = 0.8.sp,
                        color = NatBeamColors.InkDark,
                        maxLines = 1
                    )
                    Spacer(Modifier.width(8.dp))
                    Icon(
                        if (roomCopied) Icons.Outlined.Check else Icons.Outlined.ContentCopy,
                        contentDescription = "Copy invite link",
                        tint = if (roomCopied) NatBeamColors.OkGreen else NatBeamColors.InkSubtle,
                        modifier = Modifier.size(16.dp)
                    )
                }
            }

            Button(
                onClick = {
                    onCopyLink()
                    linkCopied = true
                },
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = NatBeamColors.BrandBlue),
                contentPadding = PaddingValues(horizontal = 16.dp),
                modifier = Modifier.height(46.dp)
            ) {
                Icon(
                    if (linkCopied) Icons.Outlined.Check else Icons.Outlined.Link,
                    contentDescription = null,
                    modifier = Modifier.size(17.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    if (linkCopied) "Copied" else "Copy Link",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1
                )
            }
        }

        Spacer(Modifier.height(10.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = onShowQr,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                contentPadding = PaddingValues(horizontal = 8.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.InkDark),
                modifier = Modifier.weight(1f).height(44.dp)
            ) {
                Icon(Icons.Outlined.QrCode2, contentDescription = null, tint = NatBeamColors.InkSecondary, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(5.dp))
                Text("Show QR", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }

            OutlinedButton(
                onClick = onScanQr,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                contentPadding = PaddingValues(horizontal = 8.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.InkDark),
                modifier = Modifier.weight(1f).height(44.dp)
            ) {
                Icon(Icons.Outlined.QrCodeScanner, contentDescription = null, tint = NatBeamColors.InkSecondary, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(5.dp))
                Text("Scan QR", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }

            OutlinedButton(
                onClick = {
                    joinOpen = !joinOpen
                    joinError = ""
                },
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                contentPadding = PaddingValues(horizontal = 8.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.InkDark),
                modifier = Modifier.weight(1f).height(44.dp)
            ) {
                if (joinOpen) {
                    Icon(Icons.Outlined.Close, contentDescription = null, tint = NatBeamColors.InkSecondary, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Close", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                } else {
                    Text("Join Room", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                }
            }
        }

        AnimatedVisibility(visible = joinOpen) {
            Column(modifier = Modifier.padding(top = 14.dp)) {
                HorizontalDivider(color = NatBeamColors.LineBorder)
                Spacer(Modifier.height(12.dp))
                Text(
                    "Paste invite link or room code",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    color = NatBeamColors.InkSecondary
                )
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = joinInput,
                        onValueChange = {
                            joinInput = it
                            if (joinError.isNotEmpty()) joinError = ""
                        },
                        placeholder = {
                            Text(
                                "https://lmehdi.netlify.app/?room=XXXX-XXXX#k=...",
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        },
                        singleLine = true,
                        textStyle = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = NatBeamColors.InkDark),
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedContainerColor = NatBeamColors.SurfaceWhite,
                            unfocusedContainerColor = NatBeamColors.CanvasBg,
                            focusedBorderColor = NatBeamColors.BrandBlue,
                            unfocusedBorderColor = NatBeamColors.LineBorder
                        ),
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        onClick = {
                            val err = onJoinRoom(joinInput)
                            if (err != null) {
                                joinError = err
                            } else {
                                joinInput = ""
                                joinError = ""
                                joinOpen = false
                            }
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = NatBeamColors.BrandBlue),
                        modifier = Modifier.height(50.dp)
                    ) {
                        Text("Connect", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (joinError.isNotEmpty()) {
                    Spacer(Modifier.height(6.dp))
                    Text(joinError, fontSize = 12.sp, color = NatBeamColors.BadRed, fontWeight = FontWeight.Medium)
                }
            }
        }
    }
}

@Composable
private fun SendFilesCard(
    canSend: Boolean,
    isHost: Boolean,
    hasPendingGuest: Boolean,
    queuedCount: Int,
    onPickFiles: () -> Unit,
    onSendQueued: () -> Unit,
    onClearQueued: () -> Unit
) {
    val heading = when {
        canSend -> "Drop files to send peer-to-peer"
        hasPendingGuest && !isHost -> "Waiting for host to accept"
        else -> "Waiting for a verified peer"
    }
    val subtitle = when {
        canSend -> "Streams immediately with concurrent AES-256-GCM encryption and background SHA-256 verification."
        hasPendingGuest && !isHost -> "The host must approve your request before files or clipboard items can be exchanged."
        else -> "Share the invite link or QR code with your other device to connect directly."
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(NatBeamColors.SurfaceWhite)
            .drawBehind {
                drawRoundRect(
                    color = NatBeamColors.DashedBorder,
                    cornerRadius = CornerRadius(16.dp.toPx()),
                    style = Stroke(
                        width = 1.2.dp.toPx(),
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(14f, 10f), 0f)
                    )
                )
            }
            .padding(horizontal = 24.dp, vertical = 28.dp)
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(NatBeamColors.BrandBlueSoft),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    Icons.Outlined.ArrowUpward,
                    contentDescription = null,
                    tint = NatBeamColors.BrandBlue,
                    modifier = Modifier.size(21.dp)
                )
            }
            Spacer(Modifier.height(14.dp))
            Text(
                heading,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                color = NatBeamColors.InkDark,
                textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(6.dp))
            Text(
                subtitle,
                fontSize = 12.sp,
                color = NatBeamColors.InkSecondary,
                textAlign = TextAlign.Center,
                lineHeight = 18.sp
            )
            Spacer(Modifier.height(18.dp))
            Button(
                onClick = onPickFiles,
                enabled = canSend,
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = NatBeamColors.BrandBlue,
                    disabledContainerColor = NatBeamColors.BrandBlue.copy(alpha = 0.4f),
                    disabledContentColor = Color.White.copy(alpha = 0.85f)
                ),
                contentPadding = PaddingValues(horizontal = 22.dp),
                modifier = Modifier.height(44.dp)
            ) {
                Text("Choose Files", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }

            if (queuedCount > 0) {
                Spacer(Modifier.height(14.dp))
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = NatBeamColors.BrandBlueSoft,
                    border = BorderStroke(1.dp, NatBeamColors.BrandBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            "\$queuedCount shared file(s) ready",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = NatBeamColors.InkDark
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            TextButton(onClick = onClearQueued) {
                                Text("Clear", fontSize = 12.sp, color = NatBeamColors.InkSecondary)
                            }
                            Button(
                                onClick = onSendQueued,
                                enabled = canSend,
                                shape = RoundedCornerShape(8.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = NatBeamColors.BrandBlue),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                                modifier = Modifier.height(34.dp)
                            ) {
                                Text("Send Now", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TransfersCard(
    transfers: List<TransferState>,
    onOpenSavedUri: (String) -> Unit,
    onTogglePauseResume: (String) -> Unit,
    onCancelTransfer: (String) -> Unit,
    onAcceptIncomingFile: (String) -> Unit,
    onRejectIncomingFile: (String) -> Unit
) {
    NatBeamCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Transfers", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
            Text(
                "\${transfers.size}",
                fontSize = 12.sp,
                fontFamily = FontFamily.Monospace,
                color = NatBeamColors.InkSubtle
            )
        }
        Spacer(Modifier.height(12.dp))

        if (transfers.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(NatBeamColors.CanvasBg)
                    .padding(horizontal = 16.dp, vertical = 26.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    "Sent and received files appear here with live speed, ETA, and SHA-256 verification.",
                    fontSize = 12.sp,
                    color = NatBeamColors.InkSubtle,
                    textAlign = TextAlign.Center,
                    lineHeight = 18.sp
                )
            }
        } else {
            transfers.forEachIndexed { index, item ->
                if (index > 0) {
                    HorizontalDivider(color = NatBeamColors.LineBorder, modifier = Modifier.padding(vertical = 12.dp))
                }
                TransferRow(
                    item = item,
                    onOpen = { item.savedUri?.let(onOpenSavedUri) },
                    onTogglePauseResume = { onTogglePauseResume(item.id) },
                    onCancel = { onCancelTransfer(item.id) },
                    onAccept = { onAcceptIncomingFile(item.id) },
                    onReject = { onRejectIncomingFile(item.id) }
                )
            }
        }
    }
}

@Composable
private fun TransferRow(
    item: TransferState,
    onOpen: () -> Unit,
    onTogglePauseResume: () -> Unit,
    onCancel: () -> Unit,
    onAccept: () -> Unit,
    onReject: () -> Unit
) {
    val barColor = when (item.status) {
        TransferStatus.SAVED, TransferStatus.VERIFIED, TransferStatus.VERIFIED_GCM -> NatBeamColors.OkGreen
        TransferStatus.FAILED, TransferStatus.HASH_MISMATCH -> NatBeamColors.BadRed
        TransferStatus.CANCELLED -> NatBeamColors.DashedBorder
        else -> NatBeamColors.BrandBlue
    }
    val detailColor = when (item.status) {
        TransferStatus.SAVED, TransferStatus.VERIFIED, TransferStatus.VERIFIED_GCM -> NatBeamColors.OkGreen
        TransferStatus.FAILED, TransferStatus.HASH_MISMATCH -> NatBeamColors.BadRed
        else -> NatBeamColors.InkSubtle
    }

    Column {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                item.name,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = NatBeamColors.InkDark,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            Spacer(Modifier.width(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (item.canAccept) {
                    Button(onClick = onAccept, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp), modifier = Modifier.height(34.dp)) {
                        Text("Accept", fontSize = 12.sp)
                    }
                }
                if (item.canReject) {
                    OutlinedButton(onClick = onReject, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp), modifier = Modifier.height(34.dp)) {
                        Text("Decline", fontSize = 12.sp)
                    }
                }
                if (item.savedUri != null) {
                    OutlinedButton(
                        onClick = onOpen,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.BrandBlue),
                        modifier = Modifier.height(34.dp)
                    ) {
                        Icon(Icons.Outlined.OpenInNew, contentDescription = null, modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Open", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (item.canPauseResume && (item.status == TransferStatus.ACTIVE || item.status == TransferStatus.PAUSED)) {
                    OutlinedButton(
                        onClick = onTogglePauseResume,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.InkSecondary),
                        modifier = Modifier.height(34.dp)
                    ) {
                        Icon(
                            if (item.status == TransferStatus.PAUSED) Icons.Outlined.PlayArrow else Icons.Outlined.Pause,
                            contentDescription = null,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(Modifier.width(3.dp))
                        Text(if (item.status == TransferStatus.PAUSED) "Resume" else "Pause", fontSize = 12.sp)
                    }
                }
                if (item.canCancel) {
                    OutlinedButton(
                        onClick = onCancel,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.InkSecondary),
                        modifier = Modifier.height(34.dp)
                    ) {
                        Icon(Icons.Outlined.Close, contentDescription = null, modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Cancel", fontSize = 12.sp)
                    }
                }
            }
        }
        Spacer(Modifier.height(4.dp))
        Text(
            item.detail,
            fontSize = 11.sp,
            fontFamily = FontFamily.Monospace,
            color = detailColor
        )
        Spacer(Modifier.height(8.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(6.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(NatBeamColors.TrackBg)
            ) {
                val fraction = (item.progressPct.coerceIn(0, 100)) / 100f
                Box(
                    modifier = Modifier
                        .fillMaxWidth(fraction)
                        .height(6.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(barColor)
                )
            }
            Text(
                "\${item.progressPct}%",
                fontSize = 11.sp,
                fontFamily = FontFamily.Monospace,
                color = NatBeamColors.InkSubtle,
                modifier = Modifier.width(36.dp),
                textAlign = TextAlign.End
            )
        }
    }
}

@Composable
private fun SharedClipboardCard(
    canSend: Boolean,
    isHost: Boolean,
    hasPendingGuest: Boolean,
    notes: List<SharedNoteState>,
    onSendNote: (String) -> Boolean,
    onCopyNote: (String) -> Unit
) {
    var draft by remember { mutableStateOf("") }
    var copiedNoteId by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(copiedNoteId) {
        if (copiedNoteId != null) {
            delay(1500)
            copiedNoteId = null
        }
    }

    val placeholder = when {
        canSend -> "Send text or links directly…"
        hasPendingGuest && !isHost -> "Waiting for host approval…"
        else -> "Connect a peer to send text or links…"
    }

    NatBeamCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Shared Clipboard", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
            Text("End-to-end encrypted", fontSize = 11.sp, color = NatBeamColors.InkSubtle)
        }
        Spacer(Modifier.height(12.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                enabled = canSend,
                singleLine = true,
                placeholder = { Text(placeholder, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                textStyle = TextStyle(fontSize = 13.sp, color = NatBeamColors.InkDark),
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = NatBeamColors.SurfaceWhite,
                    unfocusedContainerColor = NatBeamColors.CanvasBg,
                    disabledContainerColor = NatBeamColors.CanvasBg,
                    focusedBorderColor = NatBeamColors.BrandBlue,
                    unfocusedBorderColor = NatBeamColors.LineBorder,
                    disabledBorderColor = NatBeamColors.LineBorder
                ),
                modifier = Modifier.weight(1f)
            )
            Button(
                onClick = {
                    if (onSendNote(draft)) draft = ""
                },
                enabled = canSend && draft.isNotBlank(),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = NatBeamColors.BrandBlue,
                    disabledContainerColor = NatBeamColors.BrandBlue.copy(alpha = 0.4f),
                    disabledContentColor = Color.White.copy(alpha = 0.85f)
                ),
                contentPadding = PaddingValues(horizontal = 16.dp),
                modifier = Modifier.height(50.dp)
            ) {
                Icon(Icons.Outlined.Send, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Send", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        if (notes.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            notes.forEachIndexed { idx, note ->
                if (idx > 0) HorizontalDivider(color = NatBeamColors.LineBorder)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Top
                ) {
                    Text(
                        text = "\${note.senderName}: \${note.text}",
                        fontSize = 13.sp,
                        color = NatBeamColors.InkDark,
                        modifier = Modifier.weight(1f)
                    )
                    if (!note.isSelf) {
                        Spacer(Modifier.width(8.dp))
                        OutlinedButton(
                            onClick = {
                                onCopyNote(note.text)
                                copiedNoteId = note.id
                            },
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.InkSecondary),
                            modifier = Modifier.height(34.dp)
                        ) {
                            Icon(
                                if (copiedNoteId == note.id) Icons.Outlined.Check else Icons.Outlined.ContentCopy,
                                contentDescription = null,
                                tint = if (copiedNoteId == note.id) NatBeamColors.OkGreen else NatBeamColors.InkSecondary,
                                modifier = Modifier.size(14.dp)
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(if (copiedNoteId == note.id) "Copied" else "Copy", fontSize = 12.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PeersCard(
    peers: List<PeerState>,
    wifiDirectPeers: List<WifiDirectPeerState>,
    isHost: Boolean,
    blockedReason: String,
    onAcceptPeer: (String) -> Unit,
    onDeclinePeer: (String) -> Unit,
    onKickPeer: (String) -> Unit,
    onConnectWifiDirectPeer: (String) -> Unit
) {
    val approvedCount = peers.count { it.verified && it.admission == PeerAdmission.APPROVED }
    NatBeamCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Connected Peers", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
            Text(
                "\$approvedCount",
                fontSize = 12.sp,
                fontFamily = FontFamily.Monospace,
                color = NatBeamColors.InkSubtle
            )
        }
        Spacer(Modifier.height(10.dp))

        if (wifiDirectPeers.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(bottom = 10.dp)) {
                Text("Nearby Wi-Fi Direct devices", fontSize = 11.sp, fontWeight = FontWeight.Medium, color = NatBeamColors.InkSecondary)
                wifiDirectPeers.forEach { dev ->
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = NatBeamColors.CanvasBg,
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(dev.name, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = NatBeamColors.InkDark, modifier = Modifier.weight(1f))
                            OutlinedButton(
                                onClick = { onConnectWifiDirectPeer(dev.address) },
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                                modifier = Modifier.height(34.dp)
                            ) {
                                Text("Connect", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.BrandBlue)
                            }
                        }
                    }
                }
            }
        }

        if (peers.isEmpty()) {
            Text(
                text = if (blockedReason.isNotEmpty()) {
                    "Disconnected from this room."
                } else {
                    "No verified peer connected yet. Identity, path, and latency appear only after key verification and host approval."
                },
                fontSize = 12.sp,
                color = NatBeamColors.InkSubtle,
                lineHeight = 18.sp
            )
        } else {
            peers.forEachIndexed { idx, peer ->
                if (idx > 0) HorizontalDivider(color = NatBeamColors.LineBorder, modifier = Modifier.padding(vertical = 10.dp))
                when {
                    !peer.verified -> {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Completing handshake…", fontSize = 13.sp, color = NatBeamColors.InkSecondary)
                            Text("Verifying key", fontSize = 12.sp, fontWeight = FontWeight.Medium, color = NatBeamColors.WarnAmber)
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(
                            "Peer details stay hidden until the room encryption key is verified.",
                            fontSize = 12.sp,
                            color = NatBeamColors.InkSubtle
                        )
                    }
                    peer.admission == PeerAdmission.PENDING && isHost -> {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = NatBeamColors.BrandBlueSoft,
                            border = BorderStroke(1.dp, NatBeamColors.BrandBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        "\${peer.name} wants to join",
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = NatBeamColors.InkDark
                                    )
                                    Text("Pending", fontSize = 12.sp, fontWeight = FontWeight.Medium, color = NatBeamColors.WarnAmber)
                                }
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    "Key verified · approve to enable files and shared clipboard.",
                                    fontSize = 12.sp,
                                    color = NatBeamColors.InkSecondary
                                )
                                Spacer(Modifier.height(12.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        onClick = { onAcceptPeer(peer.id) },
                                        shape = RoundedCornerShape(8.dp),
                                        colors = ButtonDefaults.buttonColors(containerColor = NatBeamColors.BrandBlue),
                                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 0.dp),
                                        modifier = Modifier.height(38.dp)
                                    ) {
                                        Text("Accept", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                    OutlinedButton(
                                        onClick = { onDeclinePeer(peer.id) },
                                        shape = RoundedCornerShape(8.dp),
                                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                                        colors = ButtonDefaults.outlinedButtonColors(
                                            containerColor = NatBeamColors.SurfaceWhite,
                                            contentColor = NatBeamColors.InkSecondary
                                        ),
                                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 0.dp),
                                        modifier = Modifier.height(38.dp)
                                    ) {
                                        Text("Decline", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                    }
                    peer.admission == PeerAdmission.PENDING -> {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Host found", fontSize = 13.sp, color = NatBeamColors.InkSecondary)
                            Text("Awaiting approval", fontSize = 12.sp, fontWeight = FontWeight.Medium, color = NatBeamColors.WarnAmber)
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(
                            "Waiting for the host to accept your request to join.",
                            fontSize = 12.sp,
                            color = NatBeamColors.InkSubtle
                        )
                    }
                    else -> {
                        val devLabel = when (peer.deviceType) {
                            "mobile" -> "Phone"
                            "tablet" -> "Tablet"
                            else -> "Desktop"
                        }
                        val endpoint = peer.remoteIp?.let { ip ->
                            val formattedIp = if (ip.contains(":")) "[\$ip]" else ip
                            val portPart = peer.remotePort?.let { ":\$it" } ?: ""
                            val protoPart = peer.protocol?.let { " · \$it" } ?: ""
                            "\$formattedIp\$portPart\$protoPart"
                        }
                        Column {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    peer.name + if (peer.remoteIsHost) " (Host)" else "",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = NatBeamColors.InkDark
                                )
                                Text("Approved", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.OkGreen)
                            }
                            Spacer(Modifier.height(8.dp))
                            PeerMetaRow("Device", "\$devLabel · \${peer.os} · \${peer.browser}".trim(' ', '·'))
                            PeerMetaRow("Path", NatBeamProtocol.pathLabel(peer.candidateType, peer.transport))
                            if (endpoint != null) PeerMetaRow("Endpoint", endpoint)
                            if (peer.rttMs != null) PeerMetaRow("Latency", "\${peer.rttMs} ms")
                            if (isHost) {
                                Spacer(Modifier.height(10.dp))
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.End
                                ) {
                                    OutlinedButton(
                                        onClick = { onKickPeer(peer.id) },
                                        shape = RoundedCornerShape(8.dp),
                                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                                        colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.InkSecondary),
                                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 0.dp),
                                        modifier = Modifier.height(36.dp)
                                    ) {
                                        Text("Disconnect", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PeerMetaRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, fontSize = 12.sp, color = NatBeamColors.InkSubtle)
        Spacer(Modifier.width(12.dp))
        Text(
            value,
            fontSize = 11.sp,
            fontFamily = FontFamily.Monospace,
            color = NatBeamColors.InkSecondary,
            textAlign = TextAlign.End
        )
    }
}

@Composable
private fun TrackersCard(
    trackers: List<TrackerState>,
    feedUpdatedAt: Long,
    onRetry: () -> Unit,
    onSyncFeed: () -> Unit,
    onAddTracker: (String) -> String?,
    onRemoveTracker: (String) -> Unit
) {
    var manageOpen by remember { mutableStateOf(false) }
    var customUrl by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    val connectedCount = trackers.count { it.status == TrackerStatus.CONNECTED }
    val syncLabel = if (feedUpdatedAt > 0L) {
        "Synced " + DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(feedUpdatedAt))
    } else {
        "Auto-syncs every 6 h"
    }

    NatBeamCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Top
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Discovery Trackers", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                Spacer(Modifier.height(2.dp))
                Text(
                    "\$connectedCount/\${trackers.size} connected · key never shared",
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    color = NatBeamColors.InkSubtle
                )
            }
            OutlinedButton(
                onClick = onRetry,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = NatBeamColors.InkDark),
                modifier = Modifier.height(36.dp)
            ) {
                Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(5.dp))
                Text("Retry", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Spacer(Modifier.height(10.dp))

        trackers.forEachIndexed { idx, tracker ->
            if (idx > 0) HorizontalDivider(color = NatBeamColors.LineBorder)
            val statusColor = when (tracker.status) {
                TrackerStatus.CONNECTED -> NatBeamColors.OkGreen
                TrackerStatus.ERROR, TrackerStatus.TIMEOUT -> NatBeamColors.BadRed
                TrackerStatus.CONNECTING -> NatBeamColors.WarnAmber
                else -> NatBeamColors.InkSubtle
            }
            val statusText = when {
                tracker.status == TrackerStatus.CONNECTED && tracker.latencyMs != null ->
                    "connected · \${tracker.latencyMs} ms"
                else -> tracker.status.name.lowercase()
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    tracker.url.removePrefix("wss://"),
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    color = NatBeamColors.InkSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Spacer(Modifier.width(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(statusText, fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = statusColor)
                    if (manageOpen && tracker.isCustom) {
                        IconButton(
                            onClick = { onRemoveTracker(tracker.url) },
                            modifier = Modifier.size(26.dp)
                        ) {
                            Icon(Icons.Outlined.Close, contentDescription = "Remove tracker", modifier = Modifier.size(14.dp), tint = NatBeamColors.InkSubtle)
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(6.dp))
        Text(
            text = if (manageOpen) "Hide tracker controls" else "Manage trackers",
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            color = NatBeamColors.InkSecondary,
            modifier = Modifier
                .clickable { manageOpen = !manageOpen }
                .padding(vertical = 4.dp)
        )

        AnimatedVisibility(visible = manageOpen) {
            Column(modifier = Modifier.padding(top = 10.dp)) {
                HorizontalDivider(color = NatBeamColors.LineBorder)
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(syncLabel, fontSize = 12.sp, color = NatBeamColors.InkSubtle)
                    OutlinedButton(
                        onClick = onSyncFeed,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                        modifier = Modifier.height(34.dp)
                    ) {
                        Text("Update list", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                    }
                }
                Spacer(Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = customUrl,
                        onValueChange = {
                            customUrl = it
                            if (error.isNotEmpty()) error = ""
                        },
                        singleLine = true,
                        placeholder = { Text("wss://your-tracker.example/announce", fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
                        textStyle = TextStyle(fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = NatBeamColors.InkDark),
                        shape = RoundedCornerShape(10.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            unfocusedContainerColor = NatBeamColors.CanvasBg,
                            focusedBorderColor = NatBeamColors.BrandBlue,
                            unfocusedBorderColor = NatBeamColors.LineBorder
                        ),
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedButton(
                        onClick = {
                            val err = onAddTracker(customUrl)
                            if (err != null) error = err else {
                                customUrl = ""
                                error = ""
                            }
                        },
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        modifier = Modifier.height(48.dp)
                    ) {
                        Text("Add", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                    }
                }
                if (error.isNotEmpty()) {
                    Spacer(Modifier.height(4.dp))
                    Text(error, fontSize = 11.sp, color = NatBeamColors.BadRed)
                }
            }
        }
    }
}

@Composable
private fun DirectHandshakeCard(
    signalOut: String,
    signalStatus: String,
    onCreateOffer: () -> Unit,
    onApplySignal: (String) -> Unit,
    onCopyCode: (String) -> Unit,
    onShowSignalQr: (String) -> Unit
) {
    var expanded by remember { mutableStateOf(false) }
    var signalIn by remember { mutableStateOf("") }
    var copied by remember { mutableStateOf(false) }

    LaunchedEffect(copied) {
        if (copied) {
            delay(1500)
            copied = false
        }
    }

    NatBeamCard {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { expanded = !expanded },
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                "Direct handshake (if trackers are blocked)",
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = NatBeamColors.InkDark,
                modifier = Modifier.weight(1f)
            )
            Icon(
                if (expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                contentDescription = null,
                tint = NatBeamColors.InkSubtle
            )
        }

        AnimatedVisibility(visible = expanded) {
            Column(modifier = Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                HorizontalDivider(color = NatBeamColors.LineBorder)
                Text(
                    "Pair without trackers by trading a compressed Offer (NB1) and Answer (NB2) code over chat, email, or QR. Uses the exact same AES-256-GCM encryption.",
                    fontSize = 12.sp,
                    color = NatBeamColors.InkSecondary,
                    lineHeight = 17.sp
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = onCreateOffer,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                        modifier = Modifier.height(38.dp)
                    ) {
                        Text("1. Create Offer", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                    }
                    if (signalOut.isNotBlank()) {
                        OutlinedButton(
                            onClick = {
                                onCopyCode(signalOut)
                                copied = true
                            },
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                            modifier = Modifier.height(38.dp)
                        ) {
                            Icon(
                                if (copied) Icons.Outlined.Check else Icons.Outlined.ContentCopy,
                                contentDescription = null,
                                modifier = Modifier.size(14.dp),
                                tint = if (copied) NatBeamColors.OkGreen else NatBeamColors.InkDark
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(if (copied) "Copied" else "Copy Code", fontSize = 12.sp, color = NatBeamColors.InkDark)
                        }
                        OutlinedButton(
                            onClick = { onShowSignalQr(signalOut) },
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
                            modifier = Modifier.height(38.dp)
                        ) {
                            Icon(Icons.Outlined.QrCode2, contentDescription = null, modifier = Modifier.size(14.dp), tint = NatBeamColors.InkDark)
                            Spacer(Modifier.width(4.dp))
                            Text("Show QR", fontSize = 12.sp, color = NatBeamColors.InkDark)
                        }
                    }
                }

                if (signalOut.isNotBlank()) {
                    OutlinedTextField(
                        value = signalOut,
                        onValueChange = {},
                        readOnly = true,
                        maxLines = 4,
                        textStyle = TextStyle(fontSize = 10.sp, fontFamily = FontFamily.Monospace, color = NatBeamColors.InkDark),
                        shape = RoundedCornerShape(10.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            unfocusedContainerColor = NatBeamColors.CanvasBg,
                            unfocusedBorderColor = NatBeamColors.LineBorder
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                HorizontalDivider(color = NatBeamColors.LineBorder)
                Text(
                    "Paste remote Offer (NB1) or Answer (NB2)",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    color = NatBeamColors.InkSecondary
                )
                OutlinedTextField(
                    value = signalIn,
                    onValueChange = { signalIn = it },
                    placeholder = { Text("NB1:z:... or NB2:z:...", fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
                    minLines = 2,
                    maxLines = 4,
                    textStyle = TextStyle(fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = NatBeamColors.InkDark),
                    shape = RoundedCornerShape(10.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        unfocusedContainerColor = NatBeamColors.CanvasBg,
                        focusedBorderColor = NatBeamColors.BrandBlue,
                        unfocusedBorderColor = NatBeamColors.LineBorder
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedButton(
                        onClick = { onApplySignal(signalIn) },
                        enabled = signalIn.isNotBlank(),
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        modifier = Modifier.height(38.dp)
                    ) {
                        Text("Apply Code", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                    }
                    if (signalStatus.isNotBlank()) {
                        Text(signalStatus, fontSize = 12.sp, color = NatBeamColors.InkSubtle, modifier = Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
private fun QrCodeDialog(
    data: QrModalData,
    onCopy: () -> Unit,
    onDismiss: () -> Unit
) {
    val bitmap = remember(data.payload) { QrCodeGenerator.generate(data.payload, 560) }
    var copied by remember { mutableStateOf(false) }

    LaunchedEffect(copied) {
        if (copied) {
            delay(1600)
            copied = false
        }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = NatBeamColors.SurfaceWhite,
            border = BorderStroke(1.dp, NatBeamColors.LineBorder)
        ) {
            Column(
                modifier = Modifier.padding(22.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(data.title, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = NatBeamColors.InkDark)
                Spacer(Modifier.height(4.dp))
                Text(data.subtitle, fontSize = 12.sp, color = NatBeamColors.InkSecondary, textAlign = TextAlign.Center)
                Spacer(Modifier.height(16.dp))
                if (bitmap != null) {
                    Image(
                        bitmap = bitmap.asImageBitmap(),
                        contentDescription = "Pairing QR code",
                        modifier = Modifier
                            .size(220.dp)
                            .border(1.dp, NatBeamColors.LineBorder, RoundedCornerShape(12.dp))
                            .padding(6.dp)
                    )
                }
                if (data.sasLabel.isNotBlank()) {
                    Spacer(Modifier.height(12.dp))
                    Text(
                        data.sasLabel,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace,
                        color = NatBeamColors.InkSecondary
                    )
                }
                Spacer(Modifier.height(18.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = onDismiss,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        modifier = Modifier.weight(1f).height(42.dp)
                    ) {
                        Text("Close", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                    }
                    Button(
                        onClick = {
                            onCopy()
                            copied = true
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = NatBeamColors.BrandBlue),
                        modifier = Modifier.weight(1f).height(42.dp)
                    ) {
                        Text(if (copied) "Copied" else data.copyLabel, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsBottomSheet(
    settings: AppSettings,
    onSave: (AppSettings, Boolean) -> Unit,
    onClearCache: () -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var webBaseUrl by remember { mutableStateOf(settings.webBaseUrl) }
    var deviceName by remember { mutableStateOf(settings.deviceName) }
    var trackersText by remember { mutableStateOf(settings.customTrackers.joinToString("\\n")) }
    var turnEnabled by remember { mutableStateOf(settings.turn.enabled) }
    var turnUrl by remember { mutableStateOf(settings.turn.url) }
    var turnUser by remember { mutableStateOf(settings.turn.username) }
    var turnPass by remember { mutableStateOf(settings.turn.credential) }
    var autoAccept by remember { mutableStateOf(settings.autoAccept) }
    var wifiDirect by remember { mutableStateOf(settings.wifiDirectEnabled) }
    var error by remember { mutableStateOf("") }
    var cacheCleared by remember { mutableStateOf(false) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = NatBeamColors.SurfaceWhite
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Column {
                Text("Settings", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = NatBeamColors.InkDark)
                Text(
                    "Stored locally with EncryptedSharedPreferences. Zero accounts, zero telemetry.",
                    fontSize = 12.sp,
                    color = NatBeamColors.InkSubtle
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("Web App Base URL (for invite links & QR)", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                OutlinedTextField(
                    value = webBaseUrl,
                    onValueChange = { webBaseUrl = it },
                    singleLine = true,
                    textStyle = TextStyle(fontSize = 12.sp, fontFamily = FontFamily.Monospace),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("Device Display Name", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                OutlinedTextField(
                    value = deviceName,
                    onValueChange = { deviceName = it.take(40) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("Custom Trackers (one wss:// URL per line)", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                OutlinedTextField(
                    value = trackersText,
                    onValueChange = { trackersText = it },
                    minLines = 2,
                    maxLines = 4,
                    placeholder = { Text("wss://your-tracker.example/announce", fontSize = 11.sp, fontFamily = FontFamily.Monospace) },
                    textStyle = TextStyle(fontSize = 11.sp, fontFamily = FontFamily.Monospace),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            Surface(
                shape = RoundedCornerShape(12.dp),
                color = NatBeamColors.CanvasBg,
                border = BorderStroke(1.dp, NatBeamColors.LineBorder)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Custom TURN Relay (Optional)", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                            Text(
                                "Needed only for strict 5G ↔ 5G dual symmetric IPv4 CGNAT.",
                                fontSize = 11.sp,
                                color = NatBeamColors.InkSubtle
                            )
                        }
                        Switch(
                            checked = turnEnabled,
                            onCheckedChange = { turnEnabled = it },
                            colors = SwitchDefaults.colors(checkedTrackColor = NatBeamColors.BrandBlue)
                        )
                    }
                    if (turnEnabled) {
                        OutlinedTextField(
                            value = turnUrl,
                            onValueChange = {
                                turnUrl = it
                                if (error.isNotEmpty()) error = ""
                            },
                            singleLine = true,
                            placeholder = { Text("turns:turn.example.com:5349", fontSize = 12.sp, fontFamily = FontFamily.Monospace) },
                            textStyle = TextStyle(fontSize = 12.sp, fontFamily = FontFamily.Monospace),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = turnUser,
                                onValueChange = { turnUser = it },
                                singleLine = true,
                                placeholder = { Text("Username", fontSize = 12.sp) },
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = turnPass,
                                onValueChange = { turnPass = it },
                                singleLine = true,
                                visualTransformation = PasswordVisualTransformation(),
                                placeholder = { Text("Password", fontSize = 12.sp) },
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.weight(1f)
                            )
                        }
                    } else {
                        Text(
                            "No relay configured: pure P2P cannot punch through two strict carrier NATs simultaneously. Switch one device to Wi-Fi or IPv6 when needed.",
                            fontSize = 11.sp,
                            color = NatBeamColors.InkSubtle,
                            lineHeight = 16.sp
                        )
                    }
                }
            }

            Surface(
                shape = RoundedCornerShape(12.dp),
                color = NatBeamColors.CanvasBg,
                border = BorderStroke(1.dp, NatBeamColors.LineBorder)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Wi-Fi Direct (Router-free LAN)", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                        Text(
                            "Discover nearby Android devices directly without a Wi-Fi router.",
                            fontSize = 11.sp,
                            color = NatBeamColors.InkSubtle
                        )
                    }
                    Switch(
                        checked = wifiDirect,
                        onCheckedChange = { wifiDirect = it },
                        colors = SwitchDefaults.colors(checkedTrackColor = NatBeamColors.BrandBlue)
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(12.dp),
                color = NatBeamColors.CanvasBg,
                border = BorderStroke(1.dp, NatBeamColors.LineBorder)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Auto-accept verified peers", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                        Text(
                            "OFF by default so the host must explicitly approve every guest.",
                            fontSize = 11.sp,
                            color = NatBeamColors.InkSubtle
                        )
                    }
                    Switch(
                        checked = autoAccept,
                        onCheckedChange = { autoAccept = it },
                        colors = SwitchDefaults.colors(checkedTrackColor = NatBeamColors.BrandBlue)
                    )
                }
            }

            if (error.isNotEmpty()) {
                Text(error, fontSize = 12.sp, color = NatBeamColors.BadRed, fontWeight = FontWeight.Medium)
            }

            HorizontalDivider(color = NatBeamColors.LineBorder)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedButton(
                    onClick = {
                        onClearCache()
                        cacheCleared = true
                    },
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
                    modifier = Modifier.height(40.dp)
                ) {
                    Icon(Icons.Outlined.DeleteOutline, contentDescription = null, modifier = Modifier.size(16.dp), tint = NatBeamColors.InkSecondary)
                    Spacer(Modifier.width(5.dp))
                    Text(if (cacheCleared) "Cache cleared" else "Clear cache", fontSize = 12.sp, color = NatBeamColors.InkSecondary)
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = onDismiss,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, NatBeamColors.LineBorder),
                        modifier = Modifier.height(40.dp)
                    ) {
                        Text("Cancel", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = NatBeamColors.InkDark)
                    }
                    Button(
                        onClick = {
                            if (turnEnabled && !NatBeamProtocol.isValidTurnUrl(turnUrl)) {
                                error = "TURN server URL must start with turn: or turns:."
                                return@Button
                            }
                            val custom = trackersText.lineSequence()
                                .mapNotNull { NatBeamProtocol.canonicalizeWss(it) }
                                .distinct()
                                .toList()
                            val next = AppSettings(
                                webBaseUrl = NatBeamProtocol.normalizeWebBaseUrl(webBaseUrl),
                                deviceName = deviceName.trim().ifEmpty { settings.deviceName }.take(40),
                                customTrackers = custom,
                                turn = TurnSettings(turnEnabled, turnUrl.trim(), turnUser.trim(), turnPass),
                                autoAccept = autoAccept,
                                wifiDirectEnabled = wifiDirect
                            )
                            val reconnect = next.customTrackers != settings.customTrackers ||
                                next.turn.enabled != settings.turn.enabled ||
                                next.turn.url != settings.turn.url
                            onSave(next, reconnect)
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = NatBeamColors.BrandBlue),
                        modifier = Modifier.height(40.dp)
                    ) {
                        Text("Save Settings", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/ui/MainActivity.kt',
    category: 'ui',
    summary: 'Edge-to-edge host Activity handling App Links, Share Target, runtime permissions, file picker, and Open saved file intent',
    content: `package com.natbeam.app.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat

class MainActivity : ComponentActivity() {
    private val viewModel: NatBeamViewModel by viewModels()

    private val filePicker = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (!uris.isNullOrEmpty()) {
            uris.forEach { uri ->
                runCatching {
                    contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
            }
            viewModel.sendFiles(uris)
        }
    }

    private val permissionLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { _ -> }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        requestNotificationPermissionIfNeeded()
        handleIncomingIntent(intent)

        setContent {
            NatBeamTheme {
                val state by viewModel.uiState.collectAsState()
                NatBeamScreen(
                    state = state,
                    inviteUrl = viewModel.currentInviteUrl(),
                    onPickFiles = { filePicker.launch(arrayOf("*/*")) },
                    onSendQueuedShares = { viewModel.sendQueuedShares() },
                    onClearQueuedShares = { viewModel.clearQueuedShares() },
                    onOpenSavedUri = { uriString -> openSavedFile(uriString) },
                    onJoinRoom = { input -> viewModel.joinRoomInput(input) },
                    onQrScanned = { raw -> viewModel.handleQrPayload(raw) },
                    onAcceptPeer = { id -> viewModel.acceptPeer(id) },
                    onDeclinePeer = { id -> viewModel.declinePeer(id) },
                    onKickPeer = { id -> viewModel.kickPeer(id) },
                    onRequestRejoin = { viewModel.requestRejoin() },
                    onSendNote = { text -> viewModel.sendNote(text) },
                    onTogglePauseResume = { id -> viewModel.togglePauseResume(id) },
                    onCancelTransfer = { id -> viewModel.cancelTransfer(id) },
                    onAcceptIncomingFile = { id -> viewModel.acceptIncomingFile(id) },
                    onRejectIncomingFile = { id -> viewModel.rejectIncomingFile(id) },
                    onRetryTrackers = { viewModel.retryTrackers() },
                    onSyncFeed = { viewModel.syncLiveTrackers(force = true) },
                    onAddTracker = { url -> viewModel.addCustomTracker(url) },
                    onRemoveTracker = { url -> viewModel.removeCustomTracker(url) },
                    onCreateDirectOffer = { viewModel.createDirectOffer() },
                    onApplyDirectSignal = { token -> viewModel.applyDirectSignal(token) },
                    onSaveSettings = { next, reconnect ->
                        if (next.wifiDirectEnabled) requestNearbyWifiPermissionIfNeeded()
                        viewModel.saveSettings(next, reconnect)
                    },
                    onClearCache = { viewModel.clearCache() },
                    onConnectWifiDirectPeer = { address -> viewModel.connectWifiDirectPeer(address) },
                    onDismissNotice = { viewModel.dismissNotice() }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        when (intent.action) {
            Intent.ACTION_VIEW -> {
                intent.data?.let { viewModel.handleDeepLink(it) }
            }
            Intent.ACTION_SEND -> {
                val uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
                if (uri != null) viewModel.enqueueSharedUris(listOf(uri))
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                val uris = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
                }
                if (!uris.isNullOrEmpty()) viewModel.enqueueSharedUris(uris)
            }
        }
    }

    private fun openSavedFile(uriString: String) {
        val uri = Uri.parse(uriString)
        val mime = contentResolver.getType(uri) ?: "*/*"
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mime)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        runCatching { startActivity(viewIntent) }.onFailure {
            Toast.makeText(this, "No app installed to open this file type.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
            ) {
                permissionLauncher.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
            }
        }
    }

    private fun requestNearbyWifiPermissionIfNeeded() {
        val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.NEARBY_WIFI_DEVICES
        } else {
            Manifest.permission.ACCESS_FINE_LOCATION
        }
        if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
            permissionLauncher.launch(arrayOf(perm))
        }
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/natbeam/app/NatBeamProtocolTest.kt',
    category: 'tests',
    summary: 'JUnit 4 suite covering AES-256-GCM, _wt envelopes, chunk framing, NB1/NB2 codec, tie-breaker, admission gate, TURN, and helpers',
    content: `package com.natbeam.app

import com.natbeam.app.crypto.NatBeamCrypto
import com.natbeam.app.crypto.HostIdentityStore
import com.natbeam.app.model.TransportKind
import com.natbeam.app.protocol.NatBeamProtocol
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NatBeamProtocolTest {

    @Test
    fun roomCodesAndInviteUrlsAreValid() {
        val code = NatBeamProtocol.generateRoomCode()
        assertTrue(NatBeamProtocol.isValidRoomCode(code))
        val key = NatBeamCrypto.encodeBase64Url(NatBeamCrypto.generateRoomKeyBytes())
        val url = NatBeamProtocol.buildInviteUrl("https://lmehdi.netlify.app", code, key)
        assertTrue(url.startsWith("https://lmehdi.netlify.app/?room=\$code#k=\$key"))
        val parsed = NatBeamProtocol.parseInviteInput(url)
        assertNotNull(parsed)
        assertEquals(code, parsed?.room)
        assertEquals(key, parsed?.key)
    }

    @Test
    fun sha256DigestMustBePresentAndWellFormed() {
        assertTrue(NatBeamProtocol.isValidSha256Hex("0123456789abcdef".repeat(4)))
        assertTrue(NatBeamProtocol.isValidSha256Hex("ABCDEF0123456789".repeat(4)))
        assertFalse(NatBeamProtocol.isValidSha256Hex(""))
        assertFalse(NatBeamProtocol.isValidSha256Hex("not-a-digest"))
        assertFalse(NatBeamProtocol.isValidSha256Hex("0".repeat(63)))
        assertFalse(NatBeamProtocol.isValidSha256Hex("0".repeat(65)))
    }

    @Test
    fun aesGcmAndWtEnvelopeRoundTrip() {
        val key = NatBeamCrypto.generateRoomKeyBytes()
        val iv = NatBeamCrypto.randomIv()
        val msg = "NATBeam end-to-end payload".toByteArray(Charsets.UTF_8)
        val ct = NatBeamCrypto.encryptAesGcm(key, iv, msg)
        assertArrayEquals(msg, NatBeamCrypto.decryptAesGcm(key, iv, ct))

        val env = NatBeamCrypto.encryptControlEnvelope(
            key,
            JSONObject().put("kind", "note").put("id", "n1").put("senderName", "Android").put("text", "hi").put("sentAt", 1L)
        )
        assertTrue(env.contains("\\"_wt\\""))
        val decoded = NatBeamCrypto.decryptControlEnvelope(key, env)
        assertNotNull(decoded)
        assertEquals("note", decoded?.optString("kind"))
        assertEquals("hi", decoded?.optString("text"))
    }

    @Test
    fun binaryAndLanChunkFramingRoundTrip() {
        val key = NatBeamCrypto.generateRoomKeyBytes()
        val iv = NatBeamCrypto.randomIv()
        val plain = "chunk-bytes-0123456789".toByteArray(Charsets.UTF_8)
        val ct = NatBeamCrypto.encryptAesGcm(key, iv, plain)
        val frame = NatBeamProtocol.packChunk("xfer42", 7L, iv, ct)
        val unpacked = NatBeamProtocol.unpackChunk(frame)
        assertEquals("xfer42", unpacked.id)
        assertEquals(7L, unpacked.index)
        assertArrayEquals(plain, NatBeamCrypto.decryptAesGcm(key, unpacked.iv, unpacked.ct))

        val lanFrame = NatBeamProtocol.packPlainLanChunk("lan9", 12L, plain)
        val lanUnpacked = NatBeamProtocol.unpackPlainLanChunk(lanFrame)
        assertEquals("lan9", lanUnpacked.id)
        assertEquals(12L, lanUnpacked.index)
        assertArrayEquals(plain, lanUnpacked.data)
    }

    @Test
    fun chunkSizingAndNegotiationMatchBrowser() {
        assertEquals(65280, NatBeamProtocol.computeChunkSize(65536))
        assertEquals(65280, NatBeamProtocol.computeChunkSize(0))
        assertEquals(196608, NatBeamProtocol.computeChunkSize(262144))
        assertEquals(3L, NatBeamProtocol.computeTotalChunks(150_000L, 65280))
        assertEquals(0L, NatBeamProtocol.computeTotalChunks(0L, 65280))
        assertEquals(196608, NatBeamProtocol.inferChunkSize(196608, 500_000L, 3L))
        assertEquals(65280, NatBeamProtocol.inferChunkSize(0, 150_000L, 3L))
        assertEquals(196608, NatBeamProtocol.inferChunkSize(0, 500_000L, 3L))
    }

    @Test
    fun directHandshakeDeflateCodecRoundTrip() {
        val sdp = "v=0\\r\\no=- 123 2 IN IP4 127.0.0.1\\r\\ns=-\\r\\n"
        val offerToken = NatBeamProtocol.encodeDirectSignal("NB1", sdp)
        assertTrue(offerToken.startsWith("NB1:z:"))
        val decoded = NatBeamProtocol.decodeDirectSignal(offerToken)
        assertNotNull(decoded)
        assertEquals("NB1", decoded?.first)
        assertEquals(sdp, decoded?.second)
    }

    @Test
    fun hostTieBreakerAndAdmissionGateAreStrict() {
        assertTrue(NatBeamProtocol.resolveHostWins(true, 100L, "bbb", true, 200L, "aaa"))
        assertFalse(NatBeamProtocol.resolveHostWins(true, 200L, "bbb", true, 100L, "aaa"))
        assertTrue(NatBeamProtocol.resolveHostWins(true, 100L, "aaa", true, 100L, "bbb"))

        assertTrue(NatBeamProtocol.canProcessControl(false, false, "hello"))
        assertFalse(NatBeamProtocol.canProcessControl(true, false, "host:approved"))
        assertFalse(NatBeamProtocol.canProcessControl(true, false, "host:declined"))
        assertFalse(NatBeamProtocol.canProcessControl(true, false, "host:kicked"))
        assertFalse(NatBeamProtocol.canProcessControl(true, false, "file:offer"))
        assertFalse(NatBeamProtocol.canProcessControl(true, false, "note"))
        assertFalse(NatBeamProtocol.canProcessBinary(true, false))
        assertTrue(NatBeamProtocol.canProcessBinary(true, true))
    }

    @Test
    fun trackerTurnSanitizeAndFormatHelpersWork() {
        assertEquals("wss://tracker.openwebtorrent.com", NatBeamProtocol.canonicalizeWss("WSS://tracker.openwebtorrent.com:443/"))
        assertNull(NatBeamProtocol.canonicalizeWss("ws://insecure.example"))
        assertTrue(NatBeamProtocol.isValidTurnUrl("turns:turn.example.com:5349"))
        assertTrue(NatBeamProtocol.isValidTurnUrl(""))
        assertFalse(NatBeamProtocol.isValidTurnUrl("http://not-turn.example"))
        assertEquals("Local Wi-Fi (Direct TCP)", NatBeamProtocol.pathLabel("host", TransportKind.DIRECT_LAN))
        assertEquals("Relay (TURN)", NatBeamProtocol.pathLabel("relay", TransportKind.WEBRTC))
        assertEquals("report_2026_.pdf", NatBeamProtocol.sanitizeFileName("report/2026?.pdf"))
        assertEquals("1.5 KB", NatBeamProtocol.formatBytes(1536L))
        assertEquals("1m 5s", NatBeamProtocol.formatEta(65_000L, 1_000L))
    }
}
`,
  },
  {
    path: 'app/src/test/java/com/natbeam/app/NatBeamInteropTest.kt',
    category: 'tests',
    summary: 'Cross-platform interop test decrypting real WebCrypto _wt envelopes and binary chunk packets produced by the browser engine',
    content: `package com.natbeam.app

import com.natbeam.app.crypto.NatBeamCrypto
import com.natbeam.app.crypto.HostIdentityStore
import com.natbeam.app.protocol.NatBeamProtocol
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Verifies byte-for-byte wire compatibility against real WebCrypto AES-256-GCM fixtures
 * generated directly by the browser implementation (src/core/protocol.ts).
 */
class NatBeamInteropTest {
    companion object {
        private const val TEST_KEY_B64U = "DRQbIikwNz5FTFNaYWhvdn2Ei5KZoKeutbzDytHY3-Y"
        private const val HELLO_ENV = "{\\"_wt\\":{\\"iv\\":\\"AQQHCg0QExYZHB8i\\",\\"ct\\":\\"WqF41_4hdMva_4VCQ-NxUv4T4kb9HBsmHxxskNRVVGeNLYL0r3oj9o_1RVYH5B9Oe-BsfAh3S91Crzbb6uhN-ruTwTZKZV5_ETBJkxYt60rI6Z86DrELMcZGF1Frbdmcf8mNxYns06zHjT0juI8lJP4lH2ITvglOc_J6Vyu5SQ4c-xAPVwunjT2igd7meKwRkIYC7c07JH1IHd3riZSxXzxhpzu180lN2UWtpYjdWNQ\\"}}"
        private const val APPROVED_ENV = "{\\"_wt\\":{\\"iv\\":\\"Cw4RFBcaHSAjJiks\\",\\"ct\\":\\"vbFS8P_Ot2_58P9khbhDAhkaEaT_I9r7OsdaU6Erir0D1B6VuZcID9Yfe1wUGS9vKLZY8Wm5ualGeRhNVZvbFvv6uRmrk_kM_m53ANZEpL_btfZ5GKOmxr5a14BFfGo7d7EKr9WAiB1qmO3LweBgHSr4QmE\\"}}"
        private const val NOTE_ENV = "{\\"_wt\\":{\\"iv\\":\\"FRgbHiEkJyotMDM2\\",\\"ct\\":\\"QdbHXQT7aR9iiRGUbSHQectcMALzoHl85t_ngMokWuI1Uml6J_o5kMTMlt-OAsxwzMqytZAVxpSttddWPLAaimNrm0fQXv-tlYIpCeLTHhHvBl0WkBU-gD9vzsaJSwWjPoe2_Dz9ajWI3DySDNNiiwISiPfn_4tQyQ\\"}}"
        private const val OFFER_ENV = "{\\"_wt\\":{\\"iv\\":\\"HyIlKCsuMTQ3Oj1A\\",\\"ct\\":\\"ZC1bgx__bQq_Jrk2os9ZnT7KRdGXfo0Iu2mLMG2aY0RxvqzwrHTYcaJov3QatDc57fmoqvunA2GHPJWL4IGgw1oKTo7krfoxTDw8xrMIdDagZHRdxw4CH8dYpqbRZ6x0lgq3BGteslFFdDmXdZOmsr8edVZcRbHHUX3QckGLClnwnJN05FoBFtSwuvW-LZKVzxXOWpoX4G9dy8xUBfTx10WepoQ267JhQHIQ2f3HqHstK_u5JMbH\\"}}"
        private const val DONE_ENV = "{\\"_wt\\":{\\"iv\\":\\"KSwvMjU4Oz5BREdK\\",\\"ct\\":\\"275d1tXDeui_PXTplTsST5mpMMId71wjuIJBVtaVlwS91HHgmvTyAEpdsG4biAIOjUGqEXshKw60lXtm03i4_gry1bpsaRhokeDuXHpuONgC73dMbHFtbUTI0hU4hi3sfxdX__8h802r7rCxBlPfcE-1hYV8C4WAo5LqSon5LcG96TFXeAA\\"}}"
        private const val VERIFIED_ENV = "{\\"_wt\\":{\\"iv\\":\\"MzY5PD9CRUhLTlFU\\",\\"ct\\":\\"r0M4m2v4ftgECmCs_Jleq2QYlK25FXzeAigdewSAoo4YdI1f6Di9rSwOgIlkqJzhQ_5EBUDDVktQ-N-9ajn3cWKxzd19i2q8hhNOMYagfQfLfZPds4m2FAPLbujJeQ\\"}}"
        private const val CHUNK_PACKET_B64U = "DnhmZXItaW50ZXJvcC0xAAAAAlpbXF1eX2BhYmNkZV1ieCGZ-oyRFgLLX-jTQeRNpgN8H6C3LicGky8NCod0n6oKfEgPjin_GbSLizGarUQmObeOzia6GqeEGbiplg"
    }

    @Test
    fun decryptsAllBrowserControlEnvelopesWithKindSchema() {
        val key = NatBeamCrypto.decodeBase64Url(TEST_KEY_B64U)

        val hello = NatBeamCrypto.decryptControlEnvelope(key, HELLO_ENV)
        assertNotNull(hello)
        assertEquals("hello", hello?.optString("kind"))
        assertEquals("Chrome PC", hello?.optString("name"))
        assertEquals("web-inst-001", hello?.optString("instanceId"))
        assertTrue(hello?.optBoolean("isHost") == true)

        val approved = NatBeamCrypto.decryptControlEnvelope(key, APPROVED_ENV)
        assertEquals("host:approved", approved?.optString("kind"))
        assertEquals("Chrome PC", approved?.optString("name"))

        val note = NatBeamCrypto.decryptControlEnvelope(key, NOTE_ENV)
        assertEquals("note", note?.optString("kind"))
        assertEquals("hello from browser", note?.optString("text"))
        assertEquals("Chrome PC", note?.optString("senderName"))

        val offer = NatBeamCrypto.decryptControlEnvelope(key, OFFER_ENV)
        assertEquals("file:offer", offer?.optString("kind"))
        assertEquals("xfer-interop-1", offer?.optString("id"))
        assertEquals(150_000L, offer?.optLong("size"))
        assertEquals(3L, offer?.optLong("totalChunks"))
        assertEquals(65280, offer?.optInt("chunkSize"))

        val done = NatBeamCrypto.decryptControlEnvelope(key, DONE_ENV)
        assertEquals("file:done", done?.optString("kind"))
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", done?.optString("sha256"))

        val verified = NatBeamCrypto.decryptControlEnvelope(key, VERIFIED_ENV)
        assertEquals("file:verified", verified?.optString("kind"))
        assertTrue(verified?.optBoolean("verified") == true)
        assertEquals("sha256", verified?.optString("mode"))
    }

    @Test
    fun unpacksAndDecryptsBrowserBinaryChunkPacket() {
        val key = NatBeamCrypto.decodeBase64Url(TEST_KEY_B64U)
        val packet = NatBeamCrypto.decodeBase64Url(CHUNK_PACKET_B64U)
        val unpacked = NatBeamProtocol.unpackChunk(packet)
        assertEquals("xfer-interop-1", unpacked.id)
        assertEquals(2L, unpacked.index)
        val plain = NatBeamCrypto.decryptAesGcm(key, unpacked.iv, unpacked.ct)
        assertEquals("NATBeam cross-platform binary chunk 0123456789!", String(plain, Charsets.UTF_8))
    }
}
`,
  },
];
