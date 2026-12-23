import type { AndroidProjectFile } from './types';

export const NETWORK_LAYER_FILES: AndroidProjectFile[] = [
  {
    path: 'app/src/main/java/com/natbeam/app/signaling/WebTorrentTrackerClient.kt',
    category: 'network',
    summary: 'Canonical wss:// WebTorrent signaling, latency tracking, 6h ngosang trackerslist auto-sync',
    content: `package com.natbeam.app.signaling

import com.natbeam.app.protocol.NatBeamProtocol
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class WebTorrentTrackerClient(
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
) {
    companion object {
        const val FEED_URL =
            "https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_all_ws.txt"
    }

    suspend fun fetchLiveTrackers(): List<String> = withContext(Dispatchers.IO) {
        runCatching {
            val request = Request.Builder().url(FEED_URL).header("Cache-Control", "no-store").build()
            httpClient.newCall(request).execute().use { res ->
                if (!res.isSuccessful) emptyList()
                else res.body?.string().orEmpty()
                    .lineSequence()
                    .mapNotNull { NatBeamProtocol.canonicalizeWss(it) }
                    .distinct()
                    .toList()
            }
        }.getOrDefault(emptyList())
    }

    fun connect(
        url: String,
        onOpen: (WebSocket, Long) -> Unit,
        onMessage: (WebSocket, JSONObject) -> Unit,
        onState: (String) -> Unit
    ): WebSocket {
        val started = System.currentTimeMillis()
        onState("connecting")
        val request = Request.Builder().url(url).build()
        return httpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val rtt = (System.currentTimeMillis() - started).coerceAtLeast(1L)
                onState("connected")
                onOpen(webSocket, rtt)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                runCatching { JSONObject(text) }.onSuccess { onMessage(webSocket, it) }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                onState("error")
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                onState("closed")
            }
        })
    }

    fun buildOffersAnnounce(
        infoHashBinary: String,
        peerId: String,
        offers: List<Pair<String, String>>
    ): String {
        val arr = JSONArray()
        offers.forEach { (offerId, sdp) ->
            arr.put(
                JSONObject()
                    .put("offer_id", offerId)
                    .put("offer", JSONObject().put("type", "offer").put("sdp", sdp))
            )
        }
        return JSONObject()
            .put("action", "announce")
            .put("info_hash", infoHashBinary)
            .put("peer_id", peerId)
            .put("numwant", 5)
            .put("uploaded", 0)
            .put("downloaded", 0)
            .put("left", 1)
            .put("offers", arr)
            .toString()
    }

    fun buildAnswerAnnounce(
        infoHashBinary: String,
        peerId: String,
        toPeerId: String,
        offerId: String,
        answerSdp: String
    ): String = JSONObject()
        .put("action", "announce")
        .put("info_hash", infoHashBinary)
        .put("peer_id", peerId)
        .put("to_peer_id", toPeerId)
        .put("offer_id", offerId)
        .put("numwant", 0)
        .put("answer", JSONObject().put("type", "answer").put("sdp", answerSdp))
        .toString()
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/discovery/LanDiscoveryManager.kt',
    category: 'network',
    summary: 'Android NSD (mDNS) discovery with MulticastLock and hashed room tags so room keys/codes stay private on Wi-Fi',
    content: `package com.natbeam.app.discovery

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager

class LanDiscoveryManager(context: Context) {
    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    private var multicastLock: WifiManager.MulticastLock? = null
    private var registrationListener: NsdManager.RegistrationListener? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null
    private var activeServiceName: String? = null

    companion object {
        const val SERVICE_TYPE = "_natbeam._tcp."
    }

    private fun acquireMulticastLock() {
        if (multicastLock?.isHeld == true) return
        runCatching {
            val lock = wifiManager?.createMulticastLock("natbeam_nsd")?.apply {
                setReferenceCounted(false)
                acquire()
            }
            multicastLock = lock
        }
    }

    private fun releaseMulticastLockIfIdle() {
        if (registrationListener != null || discoveryListener != null) return
        runCatching {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        }
        multicastLock = null
    }

    fun advertise(hashedRoomTag: String, instancePrefix: String, port: Int) {
        stopAdvertising()
        acquireMulticastLock()
        val info = NsdServiceInfo().apply {
            serviceName = "nb-\$hashedRoomTag-\$instancePrefix"
            serviceType = SERVICE_TYPE
            setPort(port)
        }
        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(serviceInfo: NsdServiceInfo) {
                activeServiceName = serviceInfo.serviceName
            }
            override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = Unit
            override fun onServiceUnregistered(serviceInfo: NsdServiceInfo) = Unit
            override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = Unit
        }
        registrationListener = listener
        runCatching {
            nsdManager.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
        }.onFailure {
            registrationListener = null
            releaseMulticastLockIfIdle()
        }
    }

    fun discover(hashedRoomTag: String, onPeerResolved: (host: String, port: Int) -> Unit) {
        stopDiscovery()
        acquireMulticastLock()
        val expectedPrefix = "nb-\$hashedRoomTag-"
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(regType: String) = Unit

            override fun onServiceFound(service: NsdServiceInfo) {
                if (service.serviceName == activeServiceName) return
                if (!service.serviceName.startsWith(expectedPrefix)) return
                @Suppress("DEPRECATION")
                runCatching {
                    nsdManager.resolveService(service, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = Unit
                        override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                            val host = serviceInfo.host?.hostAddress ?: return
                            if (serviceInfo.port > 0) onPeerResolved(host, serviceInfo.port)
                        }
                    })
                }
            }

            override fun onServiceLost(service: NsdServiceInfo) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
        }
        discoveryListener = listener
        runCatching {
            nsdManager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
        }.onFailure {
            discoveryListener = null
            releaseMulticastLockIfIdle()
        }
    }

    fun stopAdvertising() {
        registrationListener?.let { runCatching { nsdManager.unregisterService(it) } }
        registrationListener = null
        activeServiceName = null
        releaseMulticastLockIfIdle()
    }

    fun stopDiscovery() {
        discoveryListener?.let { runCatching { nsdManager.stopServiceDiscovery(it) } }
        discoveryListener = null
        releaseMulticastLockIfIdle()
    }

    fun stopAll() {
        stopAdvertising()
        stopDiscovery()
        runCatching {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        }
        multicastLock = null
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/discovery/WifiDirectManager.kt',
    category: 'network',
    summary: 'Optional router-free Wi-Fi Direct peer discovery, PBC connect, and Android 14+ safe receiver registration',
    content: `package com.natbeam.app.discovery

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.wifi.WpsInfo
import android.net.wifi.p2p.WifiP2pConfig
import android.net.wifi.p2p.WifiP2pDevice
import android.net.wifi.p2p.WifiP2pManager
import androidx.core.content.ContextCompat

/**
 * Supports router-free Android <-> Android transfers when no Wi-Fi access point is available.
 * Callers must check NEARBY_WIFI_DEVICES (API 33+) or ACCESS_FINE_LOCATION (API <= 32) first.
 */
class WifiDirectManager(
    private val context: Context,
    private val onGroupReady: (groupOwnerHost: String, isGroupOwner: Boolean) -> Unit,
    private val onPeersChanged: (List<WifiP2pDevice>) -> Unit
) {
    private val manager = context.getSystemService(Context.WIFI_P2P_SERVICE) as? WifiP2pManager
    private var channel: WifiP2pManager.Channel? = null
    private var receiver: BroadcastReceiver? = null
    private var started = false

    @SuppressLint("MissingPermission")
    fun start() {
        if (started) return
        val mgr = manager ?: return
        val ch = mgr.initialize(context, context.mainLooper, null) ?: return
        channel = ch

        val rx = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context, intent: Intent) {
                when (intent.action) {
                    WifiP2pManager.WIFI_P2P_PEERS_CHANGED_ACTION -> {
                        mgr.requestPeers(ch) { list -> onPeersChanged(list.deviceList.toList()) }
                    }
                    WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION -> {
                        mgr.requestConnectionInfo(ch) { info ->
                            val owner = info.groupOwnerAddress?.hostAddress
                            if (info.groupFormed && !owner.isNullOrBlank()) {
                                onGroupReady(owner, info.isGroupOwner)
                            }
                        }
                    }
                }
            }
        }
        receiver = rx
        val filter = IntentFilter().apply {
            addAction(WifiP2pManager.WIFI_P2P_PEERS_CHANGED_ACTION)
            addAction(WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION)
        }
        ContextCompat.registerReceiver(context, rx, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        mgr.discoverPeers(ch, null)
        started = true
    }

    @SuppressLint("MissingPermission")
    fun connectToDevice(device: WifiP2pDevice) {
        val mgr = manager ?: return
        val ch = channel ?: return
        val config = WifiP2pConfig().apply {
            deviceAddress = device.deviceAddress
            wps.setup = WpsInfo.PBC
        }
        runCatching { mgr.connect(ch, config, null) }
    }

    fun getDiscoveredDevice(devices: List<WifiP2pDevice>, address: String): WifiP2pDevice? =
        devices.firstOrNull { it.deviceAddress == address }

    fun stop() {
        started = false
        receiver?.let { runCatching { context.unregisterReceiver(it) } }
        receiver = null
        val mgr = manager
        val ch = channel
        if (mgr != null && ch != null) {
            runCatching { mgr.stopPeerDiscovery(ch, null) }
            runCatching { mgr.removeGroup(ch, null) }
        }
        channel = null
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/transport/DirectLanTransport.kt',
    category: 'network',
    summary: 'Router-speed TCP transport w/ pooled streams, room AES-256-GCM key, TCP_NODELAY, and byte-offset Pause/Resume',
    content: `package com.natbeam.app.transport

import com.natbeam.app.crypto.NatBeamCrypto
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap

/**
 * High-speed Android <-> Android direct TCP transport with zero WebRTC/DTLS double overhead.
 *
 * Wire frame format:
 *   [1 byte type: 0x01=control JSON, 0x02=binary chunk, 0x03=resume offset, 0x04=ping, 0x05=pong]
 *   [4 bytes BE payloadLen]
 *   [12 bytes random IV]
 *   [AES-256-GCM ciphertext + 16 byte tag]
 */
class DirectLanTransport(
    private val scope: CoroutineScope,
    private val roomKey: ByteArray,
    private val onConnected: (Socket, Boolean) -> Unit,
    private val onControl: (String, Socket) -> Unit,
    private val onBinary: (ByteArray, Socket) -> Unit,
    private val onResumeRequested: (String, Socket) -> Unit,
    private val onDisconnected: (Socket) -> Unit
) {
    companion object {
        const val TYPE_CONTROL: Byte = 0x01
        const val TYPE_BINARY: Byte = 0x02
        const val TYPE_RESUME: Byte = 0x03
        const val TYPE_PING: Byte = 0x04
        const val TYPE_PONG: Byte = 0x05
        const val SOCKET_BUFFER_BYTES = 512 * 1024
        const val MAX_FRAME_BYTES = 4 * 1024 * 1024
    }

    private var serverSocket: ServerSocket? = null
    private var acceptJob: Job? = null
    private val outputStreams = ConcurrentHashMap<Socket, DataOutputStream>()

    fun startServer(preferredPort: Int = 0): Int {
        close()
        val server = if (preferredPort > 0) {
            runCatching { ServerSocket(preferredPort).apply { reuseAddress = true } }
                .getOrElse { ServerSocket(0).apply { reuseAddress = true } }
        } else {
            ServerSocket(0).apply { reuseAddress = true }
        }
        serverSocket = server
        acceptJob = scope.launch(Dispatchers.IO) {
            while (isActive && !server.isClosed) {
                val client = runCatching { server.accept() }.getOrNull() ?: break
                tuneSocket(client)
                outputStreams[client] = DataOutputStream(BufferedOutputStream(client.getOutputStream(), SOCKET_BUFFER_BYTES))
                onConnected(client, true)
                launchReader(client)
            }
        }
        return server.localPort
    }

    fun connect(host: String, port: Int) {
        scope.launch(Dispatchers.IO) {
            val socket = Socket()
            runCatching {
                tuneSocket(socket)
                socket.connect(InetSocketAddress(host, port), 5000)
                outputStreams[socket] = DataOutputStream(BufferedOutputStream(socket.getOutputStream(), SOCKET_BUFFER_BYTES))
                onConnected(socket, false)
                launchReader(socket)
            }.onFailure {
                runCatching { socket.close() }
            }
        }
    }

    fun sendFrame(socket: Socket, frameType: Byte, payload: ByteArray): Boolean {
        if (socket.isClosed) return false
        return runCatching {
            val iv = NatBeamCrypto.randomIv()
            val ct = NatBeamCrypto.encryptAesGcm(roomKey, iv, payload)
            val out = outputStreams.getOrPut(socket) {
                DataOutputStream(BufferedOutputStream(socket.getOutputStream(), SOCKET_BUFFER_BYTES))
            }
            synchronized(socket) {
                out.writeByte(frameType.toInt())
                out.writeInt(iv.size + ct.size)
                out.write(iv)
                out.write(ct)
                out.flush()
            }
            true
        }.getOrDefault(false)
    }

    fun closeSocket(socket: Socket) {
        outputStreams.remove(socket)
        runCatching { socket.close() }
    }

    private fun launchReader(socket: Socket) {
        scope.launch(Dispatchers.IO) {
            try {
                val input = DataInputStream(BufferedInputStream(socket.getInputStream(), SOCKET_BUFFER_BYTES))
                while (isActive && !socket.isClosed) {
                    val frameType = input.readByte()
                    val length = input.readInt()
                    if (length !in 28..MAX_FRAME_BYTES) break
                    val buf = ByteArray(length)
                    input.readFully(buf)
                    val iv = buf.copyOfRange(0, 12)
                    val ct = buf.copyOfRange(12, buf.size)
                    val plain = NatBeamCrypto.decryptAesGcm(roomKey, iv, ct)
                    when (frameType) {
                        TYPE_CONTROL -> onControl(String(plain, Charsets.UTF_8), socket)
                        TYPE_BINARY -> onBinary(plain, socket)
                        TYPE_RESUME -> onResumeRequested(String(plain, Charsets.UTF_8), socket)
                        TYPE_PING -> sendFrame(socket, TYPE_PONG, plain)
                        else -> Unit
                    }
                }
            } catch (_: Exception) {
                // Socket closed or tampered frame rejected by GCM tag
            } finally {
                outputStreams.remove(socket)
                runCatching { socket.close() }
                onDisconnected(socket)
            }
        }
    }

    private fun tuneSocket(socket: Socket) {
        socket.tcpNoDelay = true
        runCatching { socket.sendBufferSize = SOCKET_BUFFER_BYTES }
        runCatching { socket.receiveBufferSize = SOCKET_BUFFER_BYTES }
    }

    fun close() {
        acceptJob?.cancel()
        acceptJob = null
        outputStreams.keys.toList().forEach { sock ->
            runCatching { sock.close() }
        }
        outputStreams.clear()
        runCatching { serverSocket?.close() }
        serverSocket = null
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/transport/WebRtcTransportManager.kt',
    category: 'network',
    summary: 'WebRTC DataChannel (natbeam-wt), observer-safe backpressure, Offer/Answer ICE gathering, and RTCStats path/RTT extraction',
    content: `package com.natbeam.app.transport

import android.content.Context
import com.natbeam.app.model.TurnSettings
import com.natbeam.app.protocol.NatBeamProtocol
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

data class WebRtcPathStats(
    val candidateType: String = "direct",
    val remoteIp: String? = null,
    val remotePort: Int? = null,
    val protocol: String? = null,
    val rttMs: Int? = null
)

class WebRtcTransportManager(context: Context) {
    private val factory: PeerConnectionFactory
    private val iceListeners = ConcurrentHashMap<PeerConnection, () -> Unit>()
    private val drainWaiters = ConcurrentHashMap<DataChannel, CopyOnWriteArrayList<CompletableDeferred<Unit>>>()

    init {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(context.applicationContext)
                .createInitializationOptions()
        )
        factory = PeerConnectionFactory.builder().createPeerConnectionFactory()
    }

    fun buildRtcConfig(turn: TurnSettings): PeerConnection.RTCConfiguration {
        val servers = mutableListOf<PeerConnection.IceServer>()
        NatBeamProtocol.DEFAULT_STUN_SERVERS.forEach { url ->
            servers.add(PeerConnection.IceServer.builder(url).createIceServer())
        }
        if (turn.enabled && turn.url.isNotBlank()) {
            val builder = PeerConnection.IceServer.builder(turn.url.trim())
            if (turn.username.isNotBlank()) builder.setUsername(turn.username.trim())
            if (turn.credential.isNotEmpty()) builder.setPassword(turn.credential)
            servers.add(builder.createIceServer())
        }
        return PeerConnection.RTCConfiguration(servers).apply {
            iceCandidatePoolSize = 4
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
        }
    }

    fun createPeerConnection(
        turn: TurnSettings,
        onDataChannel: (DataChannel) -> Unit,
        onIceStateChanged: (PeerConnection.IceConnectionState) -> Unit
    ): PeerConnection? {
        var ref: PeerConnection? = null
        val observer = object : PeerConnection.Observer {
            override fun onSignalingChange(state: PeerConnection.SignalingState) = Unit
            override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) = onIceStateChanged(state)
            override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
            override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {
                if (state == PeerConnection.IceGatheringState.COMPLETE) {
                    ref?.let { iceListeners.remove(it)?.invoke() }
                }
            }
            override fun onIceCandidate(candidate: IceCandidate) = Unit
            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) = Unit
            override fun onAddStream(stream: MediaStream) = Unit
            override fun onRemoveStream(stream: MediaStream) = Unit
            override fun onDataChannel(dc: DataChannel) = onDataChannel(dc)
            override fun onRenegotiationNeeded() = Unit
        }
        ref = factory.createPeerConnection(buildRtcConfig(turn), observer)
        return ref
    }

    fun createOrderedDataChannel(pc: PeerConnection): DataChannel? {
        val init = DataChannel.Init().apply { ordered = true }
        return pc.createDataChannel(NatBeamProtocol.DATA_CHANNEL_LABEL, init)
    }

    /**
     * Attaches a SINGLE observer per DataChannel so backpressure waiters never replace message listeners.
     */
    fun attachDataChannelObserver(
        dc: DataChannel,
        onOpen: () -> Unit,
        onClose: () -> Unit,
        onText: (String) -> Unit,
        onBinary: (ByteArray) -> Unit
    ) {
        drainWaiters.putIfAbsent(dc, CopyOnWriteArrayList())
        dc.registerObserver(object : DataChannel.Observer {
            override fun onBufferedAmountChange(previousAmount: Long) {
                if (dc.bufferedAmount() <= NatBeamProtocol.BUFFER_LOW_BYTES) {
                    notifyDrainWaiters(dc)
                }
            }

            override fun onStateChange() {
                when (dc.state()) {
                    DataChannel.State.OPEN -> onOpen()
                    DataChannel.State.CLOSED -> {
                        notifyDrainWaiters(dc)
                        drainWaiters.remove(dc)
                        onClose()
                    }
                    else -> Unit
                }
            }

            override fun onMessage(buffer: DataChannel.Buffer) {
                val data = buffer.data
                val bytes = ByteArray(data.remaining())
                data.get(bytes)
                if (buffer.binary) onBinary(bytes)
                else onText(String(bytes, Charsets.UTF_8))
            }
        })
        if (dc.state() == DataChannel.State.OPEN) {
            onOpen()
        }
    }

    private fun notifyDrainWaiters(dc: DataChannel) {
        val list = drainWaiters[dc] ?: return
        val snapshot = list.toList()
        list.clear()
        snapshot.forEach { it.complete(Unit) }
    }

    fun sendText(dc: DataChannel, text: String): Boolean {
        if (dc.state() != DataChannel.State.OPEN) return false
        val bytes = text.toByteArray(Charsets.UTF_8)
        return dc.send(DataChannel.Buffer(ByteBuffer.wrap(bytes), false))
    }

    suspend fun sendBinaryWithBackpressure(
        dc: DataChannel,
        bytes: ByteArray,
        isCancelled: () -> Boolean
    ): Boolean {
        if (isCancelled() || dc.state() != DataChannel.State.OPEN) return false
        if (dc.bufferedAmount() > NatBeamProtocol.BUFFER_HIGH_BYTES) {
            val drained = CompletableDeferred<Unit>()
            val list = drainWaiters.getOrPut(dc) { CopyOnWriteArrayList() }
            list.add(drained)
            // Recheck right after registering to avoid lost wakeups.
            if (isCancelled() || dc.state() != DataChannel.State.OPEN || dc.bufferedAmount() <= NatBeamProtocol.BUFFER_LOW_BYTES) {
                list.remove(drained)
                drained.complete(Unit)
            }
            withTimeoutOrNull(15_000L) { drained.await() }
            list.remove(drained)
        }
        if (isCancelled() || dc.state() != DataChannel.State.OPEN) return false
        return dc.send(DataChannel.Buffer(ByteBuffer.wrap(bytes), true))
    }

    suspend fun createOfferAndWaitIce(pc: PeerConnection, timeoutMs: Long = 15_000L): String? {
        val gatherDone = CompletableDeferred<Unit>()
        if (pc.iceGatheringState() == PeerConnection.IceGatheringState.COMPLETE) {
            gatherDone.complete(Unit)
        } else {
            iceListeners[pc] = { gatherDone.complete(Unit) }
        }
        val offerSdp = CompletableDeferred<String?>()
        pc.createOffer(object : SimpleSdpObserver() {
            override fun onCreateSuccess(desc: SessionDescription) {
                pc.setLocalDescription(object : SimpleSdpObserver() {
                    override fun onSetSuccess() {
                        offerSdp.complete(desc.description)
                    }
                    override fun onSetFailure(error: String?) {
                        offerSdp.complete(null)
                    }
                }, desc)
            }
            override fun onCreateFailure(error: String?) {
                offerSdp.complete(null)
            }
        }, MediaConstraints())
        val sdp = offerSdp.await() ?: run {
            iceListeners.remove(pc)
            return null
        }
        val gathered = withTimeoutOrNull(timeoutMs) { gatherDone.await(); true } ?: false
        iceListeners.remove(pc)
        if (!gathered) return null
        return pc.localDescription?.description ?: sdp
    }

    suspend fun createAnswerAndWaitIce(
        pc: PeerConnection,
        remoteOfferSdp: String,
        timeoutMs: Long = 15_000L
    ): String? {
        val remoteDone = CompletableDeferred<Boolean>()
        val offerDesc = SessionDescription(SessionDescription.Type.OFFER, remoteOfferSdp)
        pc.setRemoteDescription(object : SimpleSdpObserver() {
            override fun onSetSuccess() { remoteDone.complete(true) }
            override fun onSetFailure(error: String?) { remoteDone.complete(false) }
        }, offerDesc)
        if (!remoteDone.await()) return null

        val gatherDone = CompletableDeferred<Unit>()
        if (pc.iceGatheringState() == PeerConnection.IceGatheringState.COMPLETE) {
            gatherDone.complete(Unit)
        } else {
            iceListeners[pc] = { gatherDone.complete(Unit) }
        }

        val answerSdp = CompletableDeferred<String?>()
        pc.createAnswer(object : SimpleSdpObserver() {
            override fun onCreateSuccess(desc: SessionDescription) {
                pc.setLocalDescription(object : SimpleSdpObserver() {
                    override fun onSetSuccess() { answerSdp.complete(desc.description) }
                    override fun onSetFailure(error: String?) { answerSdp.complete(null) }
                }, desc)
            }
            override fun onCreateFailure(error: String?) { answerSdp.complete(null) }
        }, MediaConstraints())

        val sdp = answerSdp.await() ?: run {
            iceListeners.remove(pc)
            return null
        }
        val gathered = withTimeoutOrNull(timeoutMs) { gatherDone.await(); true } ?: false
        iceListeners.remove(pc)
        if (!gathered) return null
        return pc.localDescription?.description ?: sdp
    }

    suspend fun setRemoteAnswer(pc: PeerConnection, answerSdp: String): Boolean {
        val done = CompletableDeferred<Boolean>()
        val desc = SessionDescription(SessionDescription.Type.ANSWER, answerSdp)
        pc.setRemoteDescription(object : SimpleSdpObserver() {
            override fun onSetSuccess() { done.complete(true) }
            override fun onSetFailure(error: String?) { done.complete(false) }
        }, desc)
        return done.await()
    }

    fun extractStats(pc: PeerConnection, onResult: (WebRtcPathStats) -> Unit) {
        pc.getStats { report ->
            val stats = report.statsMap
            var activePair: org.webrtc.RTCStats? = null
            for (stat in stats.values) {
                if (stat.type == "candidate-pair") {
                    val state = stat.members["state"]?.toString()
                    val nominated = stat.members["nominated"] as? Boolean == true
                    if (state == "succeeded" && (nominated || activePair == null)) {
                        activePair = stat
                        if (nominated) break
                    }
                }
            }
            if (activePair == null) {
                onResult(WebRtcPathStats())
                return@getStats
            }
            val remoteId = activePair.members["remoteCandidateId"]?.toString()
            val remote = if (remoteId != null) stats[remoteId] else null
            val rttSec = (activePair.members["currentRoundTripTime"] as? Number)?.toDouble()
            val rttMs = rttSec?.let { (it * 1000.0).toInt().coerceAtLeast(1) }
            val cType = remote?.members?.get("candidateType")?.toString() ?: "direct"
            val ip = (remote?.members?.get("address") ?: remote?.members?.get("ip"))?.toString()
            val port = (remote?.members?.get("port") as? Number)?.toInt()
            val protocol = remote?.members?.get("protocol")?.toString()?.uppercase()
            onResult(WebRtcPathStats(cType, ip, port, protocol, rttMs))
        }
    }

    fun closePeerConnection(pc: PeerConnection) {
        iceListeners.remove(pc)
        runCatching { pc.close() }
    }

    fun dispose() {
        iceListeners.clear()
        drainWaiters.values.forEach { list -> list.forEach { it.complete(Unit) } }
        drainWaiters.clear()
        runCatching { factory.dispose() }
    }

    private open class SimpleSdpObserver : SdpObserver {
        override fun onCreateSuccess(desc: SessionDescription) = Unit
        override fun onSetSuccess() = Unit
        override fun onCreateFailure(error: String?) = Unit
        override fun onSetFailure(error: String?) = Unit
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/natbeam/app/service/TransferForegroundService.kt',
    category: 'network',
    summary: 'Android 14/15-safe dataSync foreground service (ServiceCompat + onTimeout) with live progress, speed, ETA, and Cancel action',
    content: `package com.natbeam.app.service

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.natbeam.app.R
import com.natbeam.app.ui.MainActivity

class TransferForegroundService : Service() {
    companion object {
        const val CHANNEL_ID = "natbeam_transfers"
        const val NOTIFICATION_ID = 4201
        const val ACTION_UPDATE = "com.natbeam.app.ACTION_UPDATE_TRANSFER"
        const val ACTION_CANCEL = "com.natbeam.app.ACTION_CANCEL_TRANSFER"
        const val ACTION_STOP = "com.natbeam.app.ACTION_STOP_TRANSFER"

        @Volatile
        var onCancelRequested: (() -> Unit)? = null

        fun updateProgress(context: Context, title: String, subtitle: String, progressPct: Int) {
            val intent = Intent(context, TransferForegroundService::class.java).apply {
                action = ACTION_UPDATE
                putExtra("title", title)
                putExtra("subtitle", subtitle)
                putExtra("progress", progressPct)
            }
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun stop(context: Context) {
            runCatching {
                context.startService(
                    Intent(context, TransferForegroundService::class.java).setAction(ACTION_STOP)
                )
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_CANCEL -> {
                onCancelRequested?.invoke()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_STOP -> {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                val title = intent?.getStringExtra("title") ?: "NATBeam transfer"
                val subtitle = intent?.getStringExtra("subtitle") ?: "Encrypted P2P transfer active"
                val pct = intent?.getIntExtra("progress", 0) ?: 0
                val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                } else {
                    0
                }
                ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(title, subtitle, pct), fgsType)
            }
        }
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        onCancelRequested?.invoke()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun buildNotification(title: String, subtitle: String, pct: Int): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            99,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val cancelIntent = PendingIntent.getService(
            this,
            100,
            Intent(this, TransferForegroundService::class.java).setAction(ACTION_CANCEL),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_natbeam)
            .setColor(ContextCompat.getColor(this, R.color.natbeam_brand))
            .setContentTitle(title)
            .setContentText(subtitle)
            .setContentIntent(openIntent)
            .setProgress(100, pct.coerceIn(0, 100), pct <= 0)
            .addAction(0, "Cancel", cancelIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .build()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
`,
  },
];
