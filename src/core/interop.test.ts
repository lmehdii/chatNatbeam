import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aesGcmDecrypt,
  decryptControlMessage,
  encryptControlMessage,
  importAes256Key,
} from './crypto';
import {
  canProcessControlMessage,
  computeChunkSize,
  fromBase64Url,
  unpackBinaryChunk,
} from './protocol';
import type { ControlEnvelope, ControlMessage } from './types';

// Exact deterministic fixtures shared with app/src/test/java/com/natbeam/app/NatBeamInteropTest.kt
const TEST_KEY_B64U = 'DRQbIikwNz5FTFNaYWhvdn2Ei5KZoKeutbzDytHY3-Y';

const HELLO_ENV =
  '{"_wt":{"iv":"AQQHCg0QExYZHB8i","ct":"WqF41_4hdMva_4VCQ-NxUv4T4kb9HBsmHxxskNRVVGeNLYL0r3oj9o_1RVYH5B9Oe-BsfAh3S91Crzbb6uhN-ruTwTZKZV5_ETBJkxYt60rI6Z86DrELMcZGF1Frbdmcf8mNxYns06zHjT0juI8lJP4lH2ITvglOc_J6Vyu5SQ4c-xAPVwunjT2igd7meKwRkIYC7c07JH1IHd3riZSxXzxhpzu180lN2UWtpYjdWNQ"}}';

const APPROVED_ENV =
  '{"_wt":{"iv":"Cw4RFBcaHSAjJiks","ct":"vbFS8P_Ot2_58P9khbhDAhkaEaT_I9r7OsdaU6Erir0D1B6VuZcID9Yfe1wUGS9vKLZY8Wm5ualGeRhNVZvbFvv6uRmrk_kM_m53ANZEpL_btfZ5GKOmxr5a14BFfGo7d7EKr9WAiB1qmO3LweBgHSr4QmE"}}';

const NOTE_ENV =
  '{"_wt":{"iv":"FRgbHiEkJyotMDM2","ct":"QdbHXQT7aR9iiRGUbSHQectcMALzoHl85t_ngMokWuI1Uml6J_o5kMTMlt-OAsxwzMqytZAVxpSttddWPLAaimNrm0fQXv-tlYIpCeLTHhHvBl0WkBU-gD9vzsaJSwWjPoe2_Dz9ajWI3DySDNNiiwISiPfn_4tQyQ"}}';

const OFFER_ENV =
  '{"_wt":{"iv":"HyIlKCsuMTQ3Oj1A","ct":"ZC1bgx__bQq_Jrk2os9ZnT7KRdGXfo0Iu2mLMG2aY0RxvqzwrHTYcaJov3QatDc57fmoqvunA2GHPJWL4IGgw1oKTo7krfoxTDw8xrMIdDagZHRdxw4CH8dYpqbRZ6x0lgq3BGteslFFdDmXdZOmsr8edVZcRbHHUX3QckGLClnwnJN05FoBFtSwuvW-LZKVzxXOWpoX4G9dy8xUBfTx10WepoQ267JhQHIQ2f3HqHstK_u5JMbH"}}';

const DONE_ENV =
  '{"_wt":{"iv":"KSwvMjU4Oz5BREdK","ct":"275d1tXDeui_PXTplTsST5mpMMId71wjuIJBVtaVlwS91HHgmvTyAEpdsG4biAIOjUGqEXshKw60lXtm03i4_gry1bpsaRhokeDuXHpuONgC73dMbHFtbUTI0hU4hi3sfxdX__8h802r7rCxBlPfcE-1hYV8C4WAo5LqSon5LcG96TFXeAA"}}';

const VERIFIED_ENV =
  '{"_wt":{"iv":"MzY5PD9CRUhLTlFU","ct":"r0M4m2v4ftgECmCs_Jleq2QYlK25FXzeAigdewSAoo4YdI1f6Di9rSwOgIlkqJzhQ_5EBUDDVktQ-N-9ajn3cWKxzd19i2q8hhNOMYagfQfLfZPds4m2FAPLbujJeQ"}}';

const CHUNK_PACKET_B64U =
  'DnhmZXItaW50ZXJvcC0xAAAAAlpbXF1eX2BhYmNkZV1ieCGZ-oyRFgLLX-jTQeRNpgN8H6C3LicGky8NCod0n6oKfEgPjin_GbSLizGarUQmObeOzia6GqeEGbiplg';

const CHUNK_PLAIN_TEXT = 'NATBeam cross-platform binary chunk 0123456789!';

test('browser decrypts shared deterministic WebCrypto _wt control envelopes using kind discriminator', async () => {
  const key = await importAes256Key(TEST_KEY_B64U);

  const hello = await decryptControlMessage(key, JSON.parse(HELLO_ENV) as ControlEnvelope);
  assert.equal(hello.kind, 'hello');
  assert.equal(canProcessControlMessage('pending', false, hello.kind), true);

  const approved = await decryptControlMessage(key, JSON.parse(APPROVED_ENV) as ControlEnvelope);
  assert.equal(approved.kind, 'host:approved');
  assert.equal(canProcessControlMessage('pending', false, approved.kind), true);
  assert.ok(approved.name.length > 0);
  assert.ok(approved.os.length > 0);

  const note = await decryptControlMessage(key, JSON.parse(NOTE_ENV) as ControlEnvelope);
  assert.equal(note.kind, 'note');
  assert.equal(canProcessControlMessage('pending', false, note.kind), false);
  assert.equal(canProcessControlMessage('approved', true, note.kind), true);
  assert.ok(note.senderName.length > 0);
  assert.equal(typeof note.sentAt, 'number');

  const offer = await decryptControlMessage(key, JSON.parse(OFFER_ENV) as ControlEnvelope);
  assert.equal(offer.kind, 'file:offer');
  assert.equal(offer.chunkSize, 65280);
  assert.equal(offer.totalChunks, 3);
  assert.equal(offer.size, 150000);
  assert.equal(Math.ceil(offer.size / (offer.chunkSize ?? 65280)), offer.totalChunks);

  const done = await decryptControlMessage(key, JSON.parse(DONE_ENV) as ControlEnvelope);
  assert.equal(done.kind, 'file:done');
  assert.ok(done.sha256.length === 64);

  const verified = await decryptControlMessage(key, JSON.parse(VERIFIED_ENV) as ControlEnvelope);
  assert.equal(verified.kind, 'file:verified');
  assert.equal(verified.verified, true);
  assert.equal(verified.mode, 'sha256');
});

test('browser unpacks and decrypts shared deterministic binary chunk packet', async () => {
  const key = await importAes256Key(TEST_KEY_B64U);
  const packet = fromBase64Url(CHUNK_PACKET_B64U);
  const unpacked = unpackBinaryChunk(packet);
  assert.equal(unpacked.id, 'xfer-interop-1');
  assert.equal(unpacked.idx, 2);
  assert.equal(unpacked.iv.byteLength, 12);
  const plainBytes = await aesGcmDecrypt(key, unpacked.iv, unpacked.ct);
  assert.equal(new TextDecoder().decode(plainBytes), CHUNK_PLAIN_TEXT);
});

test('chunk sizing and Android-shaped control messages round-trip cleanly', async () => {
  assert.equal(computeChunkSize(null), 65280);
  assert.equal(computeChunkSize(262144), 196608);
  assert.equal(Math.ceil(0 / computeChunkSize(null)), 0);

  const key = await importAes256Key(TEST_KEY_B64U);
  const messages: ControlMessage[] = [
    {
      kind: 'hello',
      name: 'Android Phone',
      deviceType: 'mobile',
      os: 'Android',
      browser: 'NATBeam Android',
      isHost: false,
      createdAt: 1700000000000,
      instanceId: 'inst-android-1',
    },
    {
      kind: 'host:approved',
      name: 'Desktop Host',
      deviceType: 'desktop',
      os: 'Windows',
      browser: 'Chrome',
    },
    {
      kind: 'note',
      id: 'note-1',
      senderName: 'Android Phone',
      text: 'hello from android',
      sentAt: 1700000001000,
    },
    {
      kind: 'file:offer',
      id: 'xfer-1',
      name: 'photo.jpg',
      size: 150000,
      mime: 'image/jpeg',
      sha256: '',
      totalChunks: 3,
      chunkSize: 65280,
      senderName: 'Android Phone',
    },
    {
      kind: 'file:done',
      id: 'xfer-1',
      sha256: 'a'.repeat(64),
    },
    {
      kind: 'file:verified',
      id: 'xfer-1',
      verified: true,
      mode: 'sha256',
    },
    {
      kind: 'file:cancel',
      id: 'xfer-1',
    },
  ];

  for (const msg of messages) {
    const env = await encryptControlMessage(key, msg);
    const decoded = await decryptControlMessage(key, env);
    assert.deepEqual(decoded, msg);
  }
});
