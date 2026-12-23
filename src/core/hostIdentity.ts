import { fromBase64Url, toBase64Url } from './protocol';

const DB_NAME = 'natbeam-security';
const STORE_NAME = 'identity';
const IDENTITY_KEY = 'host-p256-v1';
const encoder = new TextEncoder();

export interface HostIdentity {
  privateKey: CryptoKey;
  publicJwk: JsonWebKey;
  publicKeyParam: string;
}

function bytesToDer(raw: Uint8Array): Uint8Array {
  if (raw.length !== 64) throw new Error('Unexpected P-256 signature size');
  const integer = (part: Uint8Array) => {
    let first = 0;
    while (first < part.length - 1 && part[first] === 0) first++;
    let value = part.slice(first);
    if (value[0] & 0x80) value = new Uint8Array([0, ...value]);
    return new Uint8Array([0x02, value.length, ...value]);
  };
  const r = integer(raw.slice(0, 32));
  const s = integer(raw.slice(32));
  const body = new Uint8Array([...r, ...s]);
  return new Uint8Array([0x30, body.length, ...body]);
}

function derToBytes(der: Uint8Array): Uint8Array {
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error('Invalid ECDSA signature');
  let offset = 2;
  if (der[offset++] !== 0x02) throw new Error('Invalid ECDSA r');
  const rLength = der[offset++];
  let r = der.slice(offset, offset + rLength);
  offset += rLength;
  if (der[offset++] !== 0x02) throw new Error('Invalid ECDSA s');
  const sLength = der[offset++];
  let s = der.slice(offset, offset + sLength);
  offset += sLength;
  if (offset !== der.length) throw new Error('Invalid ECDSA signature length');
  const trim = (value: Uint8Array) => value.length > 1 && value[0] === 0 ? value.slice(1) : value;
  r = trim(r); s = trim(s);
  if (r.length > 32 || s.length > 32 || r.length === 0 || s.length === 0) throw new Error('Invalid ECDSA integer size');
  const out = new Uint8Array(64);
  out.set(r, 32 - r.length);
  out.set(s, 64 - s.length);
  return out;
}

function encodePublicKey(jwk: JsonWebKey): string {
  const json = JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true });
  return toBase64Url(encoder.encode(json));
}

function openIdentityDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('Secure browser storage is unavailable.'));
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open secure identity storage.'));
    request.onblocked = () => reject(new Error('Identity storage is blocked by another browser tab.'));
  });
}

async function readPrivateKey(): Promise<CryptoKey | null> {
  const db = await openIdentityDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).get(IDENTITY_KEY);
      request.onsuccess = () => resolve(request.result instanceof CryptoKey ? request.result : null);
      request.onerror = () => reject(request.error ?? new Error('Could not read host identity.'));
      tx.onabort = () => reject(tx.error ?? new Error('Host identity read aborted.'));
    });
  } finally { db.close(); }
}

async function writePrivateKey(key: CryptoKey): Promise<void> {
  const db = await openIdentityDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(key, IDENTITY_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not persist host identity.'));
      tx.onabort = () => reject(tx.error ?? new Error('Host identity write aborted.'));
    });
  } finally { db.close(); }
}

export async function decodePublicKeyParam(value: string): Promise<JsonWebKey | null> {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(value))) as JsonWebKey;
    if (parsed.kty !== 'EC' || parsed.crv !== 'P-256' || !parsed.x || !parsed.y) return null;
    return { kty: 'EC', crv: 'P-256', x: parsed.x, y: parsed.y, ext: true, key_ops: ['verify'] };
  } catch { return null; }
}

export async function loadOrCreateHostIdentity(): Promise<HostIdentity> {
  if (!globalThis.crypto?.subtle || !globalThis.isSecureContext) {
    throw new Error('Secure Web Crypto requires HTTPS (or localhost).');
  }
  let privateKey: CryptoKey | null = null;
  try { privateKey = await readPrivateKey(); }
  catch { /* Generate below and report a useful storage error if persistence fails. */ }
  if (privateKey) {
    try {
      if (privateKey.algorithm.name !== 'ECDSA' || privateKey.extractable) throw new Error('Unexpected stored key');
      // A public key can be derived by exporting a temporary public-only key only when it was stored.
      // Store the public coordinates alongside the private key in IndexedDB.
      const db = await openIdentityDb();
      try {
        const stored = await new Promise<JsonWebKey | null>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(`${IDENTITY_KEY}:public`);
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => reject(req.error);
        });
        if (stored?.x && stored?.y) return { privateKey, publicJwk: stored, publicKeyParam: encodePublicKey(stored) };
      } finally { db.close(); }
    } catch { /* Re-create the identity if its stored keypair is incomplete. */ }
  }
  const generated = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const [privateJwk, publicJwk] = await Promise.all([
    crypto.subtle.exportKey('jwk', generated.privateKey),
    crypto.subtle.exportKey('jwk', generated.publicKey),
  ]);
  const nonExtractablePrivate = await crypto.subtle.importKey(
    'jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'],
  );
  try {
    const db = await openIdentityDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(nonExtractablePrivate, IDENTITY_KEY);
        store.put({ kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y, ext: true, key_ops: ['verify'] }, `${IDENTITY_KEY}:public`);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Could not persist host identity.'));
        tx.onabort = () => reject(tx.error ?? new Error('Host identity write aborted.'));
      });
    } finally { db.close(); }
  } catch {
    throw new Error('Cannot persist the host identity in this browser. Enable IndexedDB/site storage and retry.');
  }
  const publicOnly: JsonWebKey = { kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y, ext: true, key_ops: ['verify'] };
  return { privateKey: nonExtractablePrivate, publicJwk: publicOnly, publicKeyParam: encodePublicKey(publicOnly) };
}

export function hostProofPayload(room: string, message: object): string {
  const record = message as Record<string, unknown>;
  const fields = ['kind', 'name', 'deviceType', 'os', 'browser', 'isHost', 'createdAt', 'instanceId', 'issuedAt', 'recipientInstanceId', 'recipientChallenge', 'challenge'];
  return `NATBEAM-HOST-PROOF-v1\n${room}\n${fields.map((field) => `${field}=${String(record[field] ?? '')}`).join('\n')}`;
}

export async function signHostProof(privateKey: CryptoKey, room: string, message: object): Promise<string> {
  const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, encoder.encode(hostProofPayload(room, message))));
  return toBase64Url(bytesToDer(raw));
}

export async function verifyHostProof(publicJwk: JsonWebKey, signature: string, room: string, message: object): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('jwk', publicJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToBytes(fromBase64Url(signature)), encoder.encode(hostProofPayload(room, message)));
  } catch { return false; }
}
