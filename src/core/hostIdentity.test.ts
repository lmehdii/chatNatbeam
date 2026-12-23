import test from 'node:test';
import assert from 'node:assert/strict';
import { signHostProof, verifyHostProof } from './hostIdentity';

test('host signatures authenticate admin decisions and bind them to the intended guest session', async () => {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'],
  ) as CryptoKeyPair;
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const message = {
    kind: 'host:approved', name: 'Trusted host', deviceType: 'desktop', os: 'Linux', browser: 'Chromium',
    issuedAt: Date.now(), recipientInstanceId: 'guest-instance-1', recipientChallenge: 'guest-challenge-1',
  };
  const signature = await signHostProof(pair.privateKey, 'ABCD-EFGH', message);
  assert.equal(await verifyHostProof(publicJwk, signature, 'ABCD-EFGH', message), true);
  assert.equal(await verifyHostProof(publicJwk, signature, 'OTHER-ROOM', message), false);
  assert.equal(await verifyHostProof(publicJwk, signature, 'ABCD-EFGH', { ...message, recipientChallenge: 'attacker-challenge' }), false);
});
