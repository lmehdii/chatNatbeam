# Beam / NATBeam

NATBeam is a browser-first and native Android peer-to-peer file-transfer application. The browser client and Android client share the same encrypted control protocol and chunk format. Local-network Android transfers can use direct LAN/Wi-Fi Direct; cross-network transfers use WebRTC data channels and tracker-based signaling.

## Security model

- Control messages and file chunks are protected with AES-256-GCM.
- File completion requires a valid 64-character SHA-256 digest and a matching digest of the received bytes. Android now rejects absent or malformed digests before export.
- Host admission decisions are signed with a persistent P-256 host identity. The public key is pinned in the invite; approval/decline/kick proofs are bound to the joining device's instance ID and challenge.
- A room code by itself is not an invitation. Use the complete invite link or QR code so the guest receives both the room key and pinned host public key.
- Incoming files require recipient acceptance. Pending offers are bounded and expire.
- The web production build generates an offline precache for the local app shell and assets.

## Network limitations

WebRTC prefers direct peer-to-peer paths and uses STUN for NAT discovery. Direct connectivity is not guaranteed through every NAT/firewall combination. Strict dual-symmetric CGNAT or UDP-blocked networks generally require a reachable TURN relay. NATBeam does not provide a free public relay and does not claim to bypass this limitation. Configure TURN credentials in Settings when required. ICE negotiation waits for candidate gathering to complete; network recovery can retry signaling, but no client can promise uninterrupted transfer across arbitrary network changes.

## Web development

Requires Node.js 22.12+ and npm 10+.

```bash
npm install
npm test
npm run lint
npm run build
npm run dev
```

Serve `dist/` over HTTPS (or localhost during development). Browser host identity is stored in IndexedDB as a non-extractable Web Crypto key. Clearing site storage creates a new host identity and invalidates invites pinned to the old key.

## Android project and APK

The native Kotlin/Jetpack Compose project is generated from the maintained templates in `src/android/files/`:

```bash
npm run android:export
```

This writes `artifacts/NATBeam-Android.zip`. The repository's GitHub Actions workflow runs the TypeScript checks/tests, builds the web app, generates the Android project, runs Android unit tests, assembles a debug APK, calculates a SHA-256 checksum, and uploads the APK as the `Beam-Android-debug-APK` artifact. Pushes to `hardening/android-actions` or `main`, pull requests to `main`, and manual workflow dispatches trigger the build.

Debug APKs are for installation/testing. A signed release APK requires a separately managed signing key; CI intentionally does not invent or embed one.

## Default web endpoint

The generated Android app's default invite base URL is `https://lmehdi.netlify.app/`. This is the landing page used for browser/Android invite links and can be changed in Android Settings. It is not a file relay: file data travels over the negotiated direct transport or a user-configured TURN relay. The Android app can continue using native LAN transport independently of the web landing page.

## Repository and Android CI

This ZIP contains the complete application source tree and the GitHub Actions workflow. Extract the ZIP and upload its contents to the **root of your GitHub repository**. The workflow at `.github/workflows/build-apk.yml` runs on pushes, pull requests, or manual dispatches. It performs the TypeScript checks, application tests, web production build, Android project generation, Android unit tests, and debug APK assembly.

After a successful run, download the `Beam-Android-debug-APK` artifact from the Actions run. It contains the installable debug APK and its SHA-256 checksum. The `Beam-Android-source` artifact contains the generated native Android project. Debug APKs are for installation/testing. A signed release APK requires a separately managed signing key; CI intentionally does not embed one.
