import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEB_BASE_URL,
  ROOM_ALPHABET,
  buildInviteUrl,
  canProcessBinaryChunk,
  canProcessControlMessage,
  canonicalizeWssUrl,
  computeChunkSize,
  decodeDirectSignal,
  encodeDirectSignal,
  generatePeerId,
  generateRoomCode,
  isValidRoomCode,
  mergeTrackers,
  packBinaryChunk,
  parseInviteInput,
  resolveHostTieBreaker,
  sanitizeFileName,
  sortTrackersByStatusAndLatency,
  unpackBinaryChunk,
} from './protocol';
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  computeSasWords,
  decryptControlMessage,
  deriveInfoHashRaw,
  generateRoomKeyB64u,
  importAes256Key,
  sha256Hex,
} from './crypto';

test('room code matches XXXX-XXXX format and excludes ambiguous characters', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateRoomCode();
    assert.equal(isValidRoomCode(code), true, `Expected valid code: ${code}`);
    assert.equal(code.length, 9);
    assert.equal(code[4], '-');
    for (const ch of code.replace('-', '')) {
      assert.equal(ROOM_ALPHABET.includes(ch), true);
      assert.equal('01IO'.includes(ch), false);
    }
  }
});

test('peer ID uses -NB0001- prefix and 20-byte length', () => {
  const peerId = generatePeerId();
  assert.equal(peerId.startsWith('-NB0001-'), true);
  assert.equal(peerId.length, 20);
  assert.match(peerId.slice(8), /^[A-Za-z0-9]{12}$/);
});

test('invite URL builder uses configured base URL and preserves #k= fragment', () => {
  const key = generateRoomKeyB64u();
  const hostKey = 'eyJraW5kIjoiZWNfcHVibGljX2tleSJ9';
  const url = buildInviteUrl(DEFAULT_WEB_BASE_URL, 'abcd-efgh', key, hostKey);
  assert.equal(url, `https://lmehdi.netlify.app/?room=ABCD-EFGH#k=${encodeURIComponent(key)}&h=${encodeURIComponent(hostKey)}`);

  const parsed = parseInviteInput(url);
  assert.deepEqual(parsed, { room: 'ABCD-EFGH', key, hostKey, hasKey: true });

  const bareParsed = parseInviteInput('xy23-45ab');
  assert.deepEqual(bareParsed, { room: 'XY23-45AB', key: null, hostKey: null, hasKey: false });
});

test('AES-256-GCM encrypt/decrypt round-trip and tamper rejection', async () => {
  const keyRaw = generateRoomKeyB64u();
  const key = await importAes256Key(keyRaw);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode('NATBeam direct transfer payload');

  const ct = await aesGcmEncrypt(key, iv, plaintext);
  assert.equal(ct.byteLength, plaintext.byteLength + 16);

  const decrypted = await aesGcmDecrypt(key, iv, ct);
  assert.deepEqual(decrypted, plaintext);

  const tampered = ct.slice();
  tampered[tampered.byteLength - 1] ^= 0x01;
  await assert.rejects(() => aesGcmDecrypt(key, iv, tampered));

  const wrongKey = await importAes256Key(generateRoomKeyB64u());
  await assert.rejects(() => aesGcmDecrypt(wrongKey, iv, ct));
});

test('encrypted control message envelope matches _wt format', async () => {
  const key = await importAes256Key(generateRoomKeyB64u());
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const msg = {
    kind: 'note' as const,
    id: 'n-1',
    senderName: 'Android Phone',
    text: 'hello peer',
    sentAt: 1700000000000,
  };
  const ct = await aesGcmEncrypt(key, iv, new TextEncoder().encode(JSON.stringify(msg)));
  const env = {
    _wt: {
      iv: Buffer.from(iv).toString('base64url'),
      ct: Buffer.from(ct).toString('base64url'),
    },
  };
  const decoded = await decryptControlMessage(key, env);
  assert.deepEqual(decoded, msg);
});

test('SHA-1 info_hash produces exact 20 bytes derived from room code', async () => {
  const h1 = await deriveInfoHashRaw('abcd-2345');
  const h2 = await deriveInfoHashRaw('ABCD-2345');
  const h3 = await deriveInfoHashRaw('WXYZ-6789');
  assert.equal(h1.byteLength, 20);
  assert.deepEqual(h1, h2);
  assert.notDeepEqual(h1, h3);
});

test('SAS verification words are deterministic for room + key pair', async () => {
  const key = generateRoomKeyB64u();
  const w1 = await computeSasWords('ABCD-2345', key);
  const w2 = await computeSasWords('abcd-2345', key);
  const w3 = await computeSasWords('ABCD-2345', generateRoomKeyB64u());
  assert.equal(w1.length, 4);
  assert.deepEqual(w1, w2);
  assert.notDeepEqual(w1.slice(0, 2), w3.slice(0, 2));
});

test('binary chunk frame pack/unpack preserves transfer ID, index, IV, and ciphertext', () => {
  const iv = new Uint8Array(12).fill(7);
  const ct = new Uint8Array(40).fill(9);
  const packet = packBinaryChunk('xfer-12345', 42, iv, ct);
  const unpacked = unpackBinaryChunk(packet);
  assert.equal(unpacked.id, 'xfer-12345');
  assert.equal(unpacked.idx, 42);
  assert.deepEqual(unpacked.iv, iv);
  assert.deepEqual(unpacked.ct, ct);
  assert.throws(() => unpackBinaryChunk(new Uint8Array(5)));
});

test('adaptive chunk size picks 192 KB on large SCTP and safe <= 64 KB fallback', () => {
  assert.equal(computeChunkSize(262144), 192 * 1024);
  assert.equal(computeChunkSize(65536), 64 * 1024 - 256);
  assert.equal(computeChunkSize(undefined), 64 * 1024 - 256);
});

test('NB1/NB2 direct handshake compression round-trips both deflated and raw JSON', () => {
  const sampleSdp = 'v=0\r\no=- 12345 2 IN IP4 127.0.0.1\r\ns=-\r\na=ice-ufrag:abcd\r\n'.repeat(4);
  const offerZ = encodeDirectSignal('NB1', sampleSdp, false);
  assert.equal(offerZ.startsWith('NB1:z:'), true);
  assert.deepEqual(decodeDirectSignal(offerZ), { kind: 'NB1', sdp: sampleSdp });

  const answerR = encodeDirectSignal('NB2', sampleSdp, true);
  assert.equal(answerR.startsWith('NB2:r:'), true);
  assert.deepEqual(decodeDirectSignal(answerR), { kind: 'NB2', sdp: sampleSdp });

  assert.equal(decodeDirectSignal('INVALID:token'), null);
});

test('deterministic Host tie-breaker uses earlier createdAt then smaller instanceId', () => {
  assert.equal(
    resolveHostTieBreaker(
      { isHost: true, createdAt: 100, instanceId: 'bbb' },
      { isHost: true, createdAt: 200, instanceId: 'aaa' },
    ),
    true,
  );
  assert.equal(
    resolveHostTieBreaker(
      { isHost: true, createdAt: 100, instanceId: 'aaa' },
      { isHost: true, createdAt: 100, instanceId: 'bbb' },
    ),
    true,
  );
  assert.equal(
    resolveHostTieBreaker(
      { isHost: true, createdAt: 100, instanceId: 'bbb' },
      { isHost: true, createdAt: 100, instanceId: 'aaa' },
    ),
    false,
  );
});

test('strict admission gate blocks all content until verified AND approved', () => {
  for (const kind of ['note', 'file:offer', 'file:done', 'file:cancel', 'file:verified']) {
    assert.equal(canProcessControlMessage('pending', false, kind), false);
    assert.equal(canProcessControlMessage('pending', true, kind), false);
    assert.equal(canProcessControlMessage('approved', false, kind), false);
    assert.equal(canProcessControlMessage('approved', true, kind), true);
  }
  assert.equal(canProcessControlMessage('pending', false, 'hello'), true);
  assert.equal(canProcessControlMessage('pending', true, 'host:approved'), false);
  assert.equal(canProcessControlMessage('pending', true, 'host:kicked'), false);
  assert.equal(canProcessBinaryChunk('pending', true), false);
  assert.equal(canProcessBinaryChunk('approved', false), false);
  assert.equal(canProcessBinaryChunk('approved', true), true);
});

test('tracker URLs canonicalize wss:// only, deduplicate, cap at 5, and sort by latency', () => {
  assert.equal(canonicalizeWssUrl('ws://insecure.example.com'), null);
  assert.equal(canonicalizeWssUrl('https://not-a-ws.example.com'), null);
  assert.equal(
    canonicalizeWssUrl('wss://Tracker.Example.COM:443/announce/'),
    'wss://tracker.example.com/announce',
  );
  const merged = mergeTrackers(
    ['wss://custom.one/', 'wss://custom.one', 'ws://ignored.test'],
    ['wss://feed.one', 'wss://feed.two', 'wss://feed.three', 'wss://feed.four'],
  );
  assert.equal(merged.length, 5);
  assert.equal(merged[0], 'wss://custom.one');

  const sorted = sortTrackersByStatusAndLatency(
    ['wss://slow', 'wss://fast', 'wss://connecting'],
    new Map([
      ['wss://slow', 'connected'],
      ['wss://fast', 'connected'],
      ['wss://connecting', 'connecting'],
    ]),
    new Map([
      ['wss://slow', 420],
      ['wss://fast', 55],
      ['wss://connecting', 10],
    ]),
  );
  assert.deepEqual(sorted, ['wss://fast', 'wss://slow', 'wss://connecting']);
});

test('filename sanitization removes path separators and SHA-256 produces 64 hex chars', async () => {
  assert.equal(sanitizeFileName('../../evil:name?.pdf'), '.._.._evil_name_.pdf');
  const digest = await sha256Hex(new TextEncoder().encode('natbeam'));
  assert.equal(digest.length, 64);
  assert.match(digest, /^[0-9a-f]{64}$/);
});
