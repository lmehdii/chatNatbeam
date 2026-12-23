import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { ANDROID_PROJECT_FILES, buildAndroidProjectZipBytes } from './androidProject';

test('Android project ZIP is valid and includes GitHub Actions CI, Gradle, resources, Kotlin layers, and tests', () => {
  const bytes = buildAndroidProjectZipBytes();
  assert.ok(bytes.byteLength > 15_000, 'ZIP should be non-trivial');

  const files = unzipSync(bytes);
  const paths = Object.keys(files);
  assert.equal(paths.length, ANDROID_PROJECT_FILES.length);

  const required = [
    '.github/workflows/android-build.yml',
    '.gitignore',
    'README.md',
    'settings.gradle.kts',
    'build.gradle.kts',
    'gradle.properties',
    'gradle/libs.versions.toml',
    'gradle/wrapper/gradle-wrapper.properties',
    'app/build.gradle.kts',
    'app/proguard-rules.pro',
    'app/src/main/AndroidManifest.xml',
    'app/src/main/res/values/strings.xml',
    'app/src/main/res/values/colors.xml',
    'app/src/main/res/values/themes.xml',
    'app/src/main/res/xml/network_security_config.xml',
    'app/src/main/res/drawable/ic_launcher_background.xml',
    'app/src/main/res/drawable/ic_launcher_foreground.xml',
    'app/src/main/res/drawable/ic_stat_natbeam.xml',
    'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    'app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml',
    'app/src/main/java/com/natbeam/app/NatBeamApp.kt',
    'app/src/main/java/com/natbeam/app/model/NatBeamModels.kt',
    'app/src/main/java/com/natbeam/app/crypto/NatBeamCrypto.kt',
    'app/src/main/java/com/natbeam/app/crypto/HostIdentityStore.kt',
    'app/src/main/java/com/natbeam/app/protocol/NatBeamProtocol.kt',
    'app/src/main/java/com/natbeam/app/storage/SecureSettingsStore.kt',
    'app/src/main/java/com/natbeam/app/storage/TempTransferStorage.kt',
    'app/src/main/java/com/natbeam/app/signaling/WebTorrentTrackerClient.kt',
    'app/src/main/java/com/natbeam/app/discovery/LanDiscoveryManager.kt',
    'app/src/main/java/com/natbeam/app/discovery/WifiDirectManager.kt',
    'app/src/main/java/com/natbeam/app/transport/DirectLanTransport.kt',
    'app/src/main/java/com/natbeam/app/transport/WebRtcTransportManager.kt',
    'app/src/main/java/com/natbeam/app/service/TransferForegroundService.kt',
    'app/src/main/java/com/natbeam/app/ui/QrCodeGenerator.kt',
    'app/src/main/java/com/natbeam/app/ui/QrScannerScreen.kt',
    'app/src/main/java/com/natbeam/app/ui/NatBeamTheme.kt',
    'app/src/main/java/com/natbeam/app/ui/NatBeamViewModel.kt',
    'app/src/main/java/com/natbeam/app/ui/NatBeamScreen.kt',
    'app/src/main/java/com/natbeam/app/ui/MainActivity.kt',
    'app/src/test/java/com/natbeam/app/NatBeamProtocolTest.kt',
    'app/src/test/java/com/natbeam/app/NatBeamInteropTest.kt',
  ];

  for (const req of required) {
    assert.ok(files[req], `Missing required file in ZIP: ${req}`);
    const content = strFromU8(files[req]);
    assert.ok(content.trim().length > 0, `File is empty: ${req}`);
    assert.equal(content.includes('undefined'), false, `Unexpected 'undefined' in ${req}`);
  }

  const workflow = strFromU8(files['.github/workflows/android-build.yml']);
  assert.ok(workflow.includes('gradle/actions/setup-gradle@v4'));
  assert.ok(workflow.includes('gradle testDebugUnitTest'));
  assert.ok(workflow.includes('gradle assembleDebug'));
  assert.ok(workflow.includes('actions/upload-artifact@v4'));

  const appGradle = strFromU8(files['app/build.gradle.kts']);
  assert.ok(appGradle.includes('https://lmehdi.netlify.app/'));
});

test('generated Kotlin files have balanced braces, no escaped interpolation leaks, and no raw newlines in joinToString', () => {
  for (const file of ANDROID_PROJECT_FILES) {
    if (!file.path.endsWith('.kt')) continue;
    assert.equal(
      file.content.includes('\\${'),
      false,
      `Found broken escaped interpolation in ${file.path}`,
    );
    assert.equal(
      file.content.includes('joinToString("\n")'),
      false,
      `Found literal newline inside joinToString in ${file.path}`,
    );
    const open = (file.content.match(/\{/g) || []).length;
    const close = (file.content.match(/\}/g) || []).length;
    assert.equal(open, close, `Unbalanced braces in ${file.path}: ${open} vs ${close}`);
    assert.equal(
      file.content.includes('.put("t",'),
      false,
      `Found legacy control discriminator .put("t", ...) in ${file.path} — must use "kind"`,
    );
    assert.equal(
      file.content.includes('optString("t"'),
      false,
      `Found legacy control discriminator optString("t"...) in ${file.path} — must use "kind"`,
    );
  }
});

test('critical Android 14/15, WebRTC backpressure, wiring, and UX safety invariants hold', () => {
  const byPath = (p: string) => {
    const f = ANDROID_PROJECT_FILES.find((item) => item.path === p);
    assert.ok(f, `Missing ${p}`);
    return f.content;
  };

  // WebRTC backpressure must NOT re-register observer inside sendBinaryWithBackpressure
  const rtc = byPath('app/src/main/java/com/natbeam/app/transport/WebRtcTransportManager.kt');
  const sendIdx = rtc.indexOf('suspend fun sendBinaryWithBackpressure');
  assert.ok(sendIdx > 0);
  const sendSlice = rtc.slice(sendIdx, rtc.indexOf('suspend fun createOfferAndWaitIce'));
  assert.equal(sendSlice.includes('registerObserver'), false, 'sendBinaryWithBackpressure must not overwrite observer');
  assert.ok(rtc.includes('createAnswerAndWaitIce'));
  assert.ok(rtc.includes('setRemoteAnswer'));
  assert.ok(rtc.includes('extractStats'));

  // NSD acquires & releases MulticastLock
  const lan = byPath('app/src/main/java/com/natbeam/app/discovery/LanDiscoveryManager.kt');
  assert.ok(lan.includes('acquireMulticastLock()'));
  assert.ok((lan.match(/acquireMulticastLock\(\)/g) || []).length >= 3); // definition + advertise + discover

  // Android 14+ Wi-Fi Direct BroadcastReceiver safety
  const wifi = byPath('app/src/main/java/com/natbeam/app/discovery/WifiDirectManager.kt');
  assert.ok(wifi.includes('RECEIVER_NOT_EXPORTED'));
  assert.ok(wifi.includes('connectToDevice'));

  // Android 14/15 foreground service safety
  const fgs = byPath('app/src/main/java/com/natbeam/app/service/TransferForegroundService.kt');
  assert.ok(fgs.includes('ServiceCompat.startForeground'));
  assert.ok(fgs.includes('FOREGROUND_SERVICE_TYPE_DATA_SYNC'));
  assert.ok(fgs.includes('override fun onTimeout'));
  assert.ok(fgs.includes('R.drawable.ic_stat_natbeam'));

  // ViewModel full wiring
  const vm = byPath('app/src/main/java/com/natbeam/app/ui/NatBeamViewModel.kt');
  assert.ok(vm.includes('encryptControlEnvelope') && vm.includes('decryptControlEnvelope'));
  assert.ok(vm.includes('HostIdentityStore.verify'));
  assert.ok(vm.includes('recipientChallenge'));
  assert.ok(vm.includes('120_000L'));
  assert.ok(vm.includes('verifyAndExportAtomically'));
  assert.ok(vm.includes('ConnectivityManager.NetworkCallback'));
  assert.ok(vm.includes('createDirectOffer'));
  assert.ok(vm.includes('applyDirectSignal'));
  assert.ok(vm.includes('togglePauseResume'));
  assert.ok(vm.includes('enqueueSharedUris'));
  assert.ok(vm.includes('PARTIAL_WAKE_LOCK'));
  assert.ok(vm.includes('.put("kind",'));
  assert.ok(vm.includes('optString("kind"'));
  assert.ok(vm.includes('"totalChunks"'));
  assert.ok(vm.includes('"chunkSize"'));
  assert.ok(vm.includes('inferChunkSize'));
  assert.ok(vm.includes('isReceiveComplete'));
  assert.ok(vm.includes('connectWifiDirectPeer'));
  assert.ok(vm.includes('WIFI_DIRECT_PORT'));
  assert.ok(vm.includes('put("verified",'));
  assert.ok(vm.includes('put("mode",'));
  assert.ok(vm.includes('sha.reset()'));

  // Host trust must be backed by a persistent, non-exportable Android Keystore identity.
  const hostIdentity = byPath('app/src/main/java/com/natbeam/app/crypto/HostIdentityStore.kt');
  assert.ok(hostIdentity.includes('AndroidKeyStore'));
  assert.ok(hostIdentity.includes('SHA256withECDSA'));
  assert.ok(hostIdentity.includes('PROOF_FIELDS'));
  assert.ok(hostIdentity.includes('NATBEAM-HOST-PROOF-v1'));

  // Compose UI parity & security rules
  const screen = byPath('app/src/main/java/com/natbeam/app/ui/NatBeamScreen.kt');
  assert.ok(screen.includes('DirectHandshakeCard'));
  assert.ok(screen.includes('TransfersCard'));
  assert.ok(screen.includes('SharedClipboardCard'));
  assert.ok(screen.includes('PeersCard'));
  assert.ok(screen.includes('TrackersCard'));
  assert.ok(screen.includes('SettingsBottomSheet'));
  assert.ok(screen.includes('Request to join again'));
  assert.ok(screen.includes('Wi-Fi Direct'));
  assert.ok(screen.includes('wifiDirectPeers'));
  assert.ok(screen.includes('onConnectWifiDirectPeer'));
  assert.equal(screen.includes('New Room'), false, 'Must not include New Room button');
  assert.equal(screen.includes('Save HTML'), false, 'Must not include Save HTML button');
  assert.equal(screen.includes('roomKeyB64u'), false, 'Must never render raw #k= key on screen');

  // Shared cross-platform interop test fixture parity
  const interopTest = byPath('app/src/test/java/com/natbeam/app/NatBeamInteropTest.kt');
  assert.ok(interopTest.includes('TEST_KEY_B64U'));
  assert.ok(interopTest.includes('CHUNK_PACKET_B64U'));

  // QR Scanner enhancements
  const scanner = byPath('app/src/main/java/com/natbeam/app/ui/QrScannerScreen.kt');
  assert.ok(scanner.includes('enableTorch'));
  assert.ok(scanner.includes('PickVisualMedia'));

  // Path-traversal and mandatory SHA-256 guards on temp transfer files.
  const storage = byPath('app/src/main/java/com/natbeam/app/storage/TempTransferStorage.kt');
  assert.ok(storage.includes('safeId('));
  assert.ok(storage.includes('!NatBeamProtocol.isValidSha256Hex(expectedSha256)'));
  assert.equal(storage.includes('if (expectedSha256.isBlank()) return true'), false);
  const protocol = byPath('app/src/main/java/com/natbeam/app/protocol/NatBeamProtocol.kt');
  assert.ok(protocol.includes('fun isValidSha256Hex(value: String)'));
});
