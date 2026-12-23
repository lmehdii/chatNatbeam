import {
  SAS_WORDS,
  fromBase64Url,
  getRandomBytes,
  toBase64Url,
  toLatin1BinaryString,
} from './protocol';
import type { ControlEnvelope, ControlMessage } from './types';

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (AES-256-GCM) requires a secure HTTPS or localhost context.');
  }
  return subtle;
}

export function generateRoomKeyB64u(): string {
  return toBase64Url(getRandomBytes(32));
}

export async function importAes256Key(keyB64u: string): Promise<CryptoKey> {
  const raw = fromBase64Url(keyB64u);
  if (raw.byteLength !== 32) {
    throw new Error('Room key must decode to exactly 32 bytes (256-bit AES-GCM).');
  }
  return getSubtle().importKey(
    'raw',
    raw as BufferSource,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function aesGcmEncrypt(
  key: CryptoKey,
  iv: Uint8Array,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  const cipherBuffer = await getSubtle().encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 },
    key,
    plaintext as BufferSource,
  );
  return new Uint8Array(cipherBuffer);
}

export async function aesGcmDecrypt(
  key: CryptoKey,
  iv: Uint8Array,
  ctWithTag: Uint8Array,
): Promise<Uint8Array> {
  const plainBuffer = await getSubtle().decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 },
    key,
    ctWithTag as BufferSource,
  );
  return new Uint8Array(plainBuffer);
}

export async function encryptControlMessage(
  key: CryptoKey,
  message: ControlMessage,
): Promise<ControlEnvelope> {
  const iv = getRandomBytes(12);
  const plain = TEXT_ENCODER.encode(JSON.stringify(message));
  const ct = await aesGcmEncrypt(key, iv, plain);
  return {
    _wt: {
      iv: toBase64Url(iv),
      ct: toBase64Url(ct),
    },
  };
}

export async function decryptControlMessage(
  key: CryptoKey,
  envelope: ControlEnvelope,
): Promise<ControlMessage> {
  if (!envelope?._wt?.iv || !envelope?._wt?.ct) {
    throw new Error('Invalid encrypted control envelope');
  }
  const iv = fromBase64Url(envelope._wt.iv);
  const ct = fromBase64Url(envelope._wt.ct);
  const plain = await aesGcmDecrypt(key, iv, ct);
  return JSON.parse(TEXT_DECODER.decode(plain)) as ControlMessage;
}

export async function deriveInfoHashRaw(roomCode: string): Promise<Uint8Array> {
  const input = TEXT_ENCODER.encode(`natbeam-wt-discovery-v1:${roomCode.trim().toUpperCase()}`);
  const digest = await getSubtle().digest('SHA-1', input as BufferSource);
  return new Uint8Array(digest).slice(0, 20);
}

export async function deriveInfoHashBinary(roomCode: string): Promise<string> {
  return toLatin1BinaryString(await deriveInfoHashRaw(roomCode));
}

export async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const buf = data instanceof Uint8Array ? (data as BufferSource) : data;
  const digest = await getSubtle().digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function computeSasWords(
  roomCode: string,
  keyB64u: string,
): Promise<[string, string, string, string]> {
  const input = TEXT_ENCODER.encode(`NATBeam-SAS-v1:${roomCode.trim().toUpperCase()}:${keyB64u}`);
  const digest = new Uint8Array(await getSubtle().digest('SHA-256', input as BufferSource));
  return [
    SAS_WORDS[digest[0] % SAS_WORDS.length],
    SAS_WORDS[digest[1] % SAS_WORDS.length],
    SAS_WORDS[digest[2] % SAS_WORDS.length],
    SAS_WORDS[digest[3] % SAS_WORDS.length],
  ];
}
