import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import type { SignableKnowledgeFile } from '@telesphoros/cpic-schema';
import { checkSignatures, parseSignerKeys, signingMessage, SignerKeysError, type SignerKeySet } from './signatures';
import { signatureBy, signerKeysJson, TEST_SIGNERS, type TestSigner } from '../../../test/helpers/knowledge';

const pem = (key: KeyObject) => key.export({ type: 'spki', format: 'pem' }).toString();

describe('the signed message', () => {
  it('is a fixed tag, the file id and the content hash, one per line', () => {
    expect(signingMessage('drugx-genea', 'a'.repeat(64)).toString('utf8')).toBe(`telesphoros-knowledge/1\ndrugx-genea\n${'a'.repeat(64)}`);
  });
});

describe('KNOWLEDGE_SIGNER_KEYS', () => {
  it('reads key id to P-256 public key, and nothing at all as an empty list', () => {
    expect([...parseSignerKeys(signerKeysJson()).keys()]).toEqual(TEST_SIGNERS.map((s) => s.keyId));
    expect(parseSignerKeys(undefined).size).toBe(0);
    expect(parseSignerKeys('  ').size).toBe(0);
  });

  it.each([
    ['not JSON', '{', 'not valid JSON'],
    ['an array', '[]', 'must be a JSON object'],
    ['a bad key id', JSON.stringify({ 'Signer A': pem(TEST_SIGNERS[0]!.publicKey) }), 'not a short lower-case id'],
    ['text that is not a key', JSON.stringify({ 'signer-a': 'secret-looking-text' }), 'the key for "signer-a" is not a PEM public key'],
    ['an RSA key', JSON.stringify({ 'signer-a': pem(generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey) }), 'is not a P-256 key'],
    ['a P-384 key', JSON.stringify({ 'signer-a': pem(generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey) }), 'is not a P-256 key'],
    ['more than twenty signers', JSON.stringify(Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`signer-${i}`, pem(TEST_SIGNERS[0]!.publicKey)]))), 'more than 20'],
  ])('refuses %s, and the message never repeats what it was given', (_name, json, message) => {
    let thrown: unknown;
    try {
      parseSignerKeys(json);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(SignerKeysError);
    expect((thrown as Error).message).toContain(message);
    expect((thrown as Error).message).not.toContain('secret-looking-text');
    expect((thrown as Error).message).not.toContain('BEGIN PUBLIC KEY');
  });

  describe('two signers hold two keys', () => {
    const a = TEST_SIGNERS[0]!;
    /** The same public key written with its point compressed: other bytes, other PEM text, one key. */
    const compressedPem = (key: KeyObject, mirrored = false) => {
      const jwk = key.export({ format: 'jwk' });
      const x = Buffer.from(jwk.x!, 'base64url');
      // `mirrored` gives the other point with the same x: a different key that shares half its coordinates with this one.
      const odd = ((Buffer.from(jwk.y!, 'base64url').at(-1)! & 1) === 1) !== mirrored;
      const der = Buffer.concat([Buffer.from('3039301306072a8648ce3d020106082a8648ce3d030107032200', 'hex'), Buffer.from([odd ? 3 : 2]), x]);
      return `-----BEGIN PUBLIC KEY-----\n${der.toString('base64')}\n-----END PUBLIC KEY-----\n`;
    };

    it.each([
      ['the same PEM text', pem(a.publicKey)],
      ['the same key in another encoding', compressedPem(a.publicKey)],
      ['the private half of the same key', a.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()],
    ])('refuses two key ids that hold one key (%s), naming the ids and never the key', (name, second) => {
      expect(second === pem(a.publicKey)).toBe(name === 'the same PEM text'); // the other two cases really are different text
      let thrown: unknown;
      try {
        parseSignerKeys(JSON.stringify({ 'signer-a': pem(a.publicKey), 'signer-b': second }));
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(SignerKeysError);
      expect((thrown as Error).message).toBe('KNOWLEDGE_SIGNER_KEYS: "signer-a" and "signer-b" hold the same key. Each signer needs a key of their own.');
      expect((thrown as Error).message).not.toContain('BEGIN');
    });

    it('control: two different keys are two signers, whatever their encoding', () => {
      expect(parseSignerKeys(JSON.stringify({ 'signer-a': pem(a.publicKey), 'signer-b': compressedPem(TEST_SIGNERS[1]!.publicKey) })).size).toBe(2);
      // The whole point is compared: a key that shares only its x coordinate with another is a different key.
      expect(parseSignerKeys(JSON.stringify({ 'signer-a': pem(a.publicKey), 'signer-b': compressedPem(a.publicKey, true) })).size).toBe(2);
    });
  });
});

/**
 * ML-DSA-65 beside P-256 (post-quantum plan, slice B). KMS-free: throwaway ML-DSA keys made here sign, and the loader's own check verifies. With both keys
 * configured, a signer counts only when both signatures verify (decision D3). Defect injection: a changed byte, a wrong key, an ECDSA signature presented
 * as ML-DSA, and a valid ECDSA signature beside an invalid ML-DSA one must each be refused.
 */
describe('ML-DSA-65 signatures', () => {
  const PREFIX = Buffer.from('308207b2300b0609608648016503040312038207a100', 'hex');
  const mlDsaPem = (publicKey: Uint8Array) => `-----BEGIN PUBLIC KEY-----\n${Buffer.concat([PREFIX, publicKey]).toString('base64')}\n-----END PUBLIC KEY-----\n`;
  const [a, b] = TEST_SIGNERS as [TestSigner, TestSigner];
  const mlA = ml_dsa65.keygen();
  const mlB = ml_dsa65.keygen();
  function trustBoth(): string {
    return JSON.stringify({
      [a.keyId]: { 'ecdsa-p256-sha256': pem(a.publicKey), 'ml-dsa-65': mlDsaPem(mlA.publicKey) },
      [b.keyId]: { 'ecdsa-p256-sha256': pem(b.publicKey), 'ml-dsa-65': mlDsaPem(mlB.publicKey) },
    });
  }
  const ID = 'drugx-genea';
  const HASH = 'c'.repeat(64);
  const mlSignature = (keyId: string, secretKey: Uint8Array, hash = HASH) => ({
    keyId,
    algorithm: 'ml-dsa-65' as const,
    signature: Buffer.from(ml_dsa65.sign(signingMessage(ID, hash), secretKey)).toString('base64'),
  });
  // checkSignatures reads the file's id and review block only; the rest of a knowledge file is not needed here.
  function fileWith(signatures: unknown[]): SignableKnowledgeFile {
    const review = { status: 'reviewed', reviewedBy: 'A. Reviewer', reviewedAt: '2026-12-06', contentSha256: HASH, signatures };
    return { id: ID, review } as unknown as SignableKnowledgeFile;
  }
  const check = (signatures: unknown[], json = trustBoth()) => checkSignatures('f', fileWith(signatures), HASH, parseSignerKeys(json));
  // A failed ML-DSA signature leaves its signer without one, so the D3 rule reports that too.
  const mlDsaRefused = (keyId: string) => [
    `f: the ml-dsa-65 signature by "${keyId}" does not match this file's content.`,
    `f: "${keyId}" must also sign with ml-dsa-65: every algorithm configured for a signer is required.`,
  ];
  const allFour = () => [signatureBy(a, ID, HASH), mlSignature(a.keyId, mlA.secretKey), signatureBy(b, ID, HASH), mlSignature(b.keyId, mlB.secretKey)];

  it('reads a signer with both keys, the ML-DSA key as its 1952 raw bytes', () => {
    const set = parseSignerKeys(trustBoth()).get(a.keyId) as SignerKeySet;
    expect(set.ecdsa?.asymmetricKeyDetails?.namedCurve).toBe('prime256v1');
    expect(Buffer.from(set.mlDsa!).equals(Buffer.from(mlA.publicKey))).toBe(true);
  });

  it.each([
    ['a P-256 key given as ML-DSA', { 'ml-dsa-65': pem(a.publicKey) }, 'the ml-dsa-65 key for "signer-a" is not an ML-DSA-65 PEM public key'],
    ['an ML-DSA key one byte short', { 'ml-dsa-65': mlDsaPem(mlA.publicKey.subarray(1)) }, 'is not an ML-DSA-65 PEM public key'],
    ['text that is not a key', { 'ml-dsa-65': 'secret-looking-text' }, 'is not an ML-DSA-65 PEM public key'],
    // Whether this Node can read an ML-DSA key at all decides which of the two refusals it is; either way it is not a P-256 key.
    ['an ML-DSA key given as ECDSA', { 'ecdsa-p256-sha256': mlDsaPem(mlA.publicKey) }, 'the key for "signer-a" is not a'],
    ['an unknown algorithm', { 'rsa-sha256': pem(a.publicKey) }, 'must name ecdsa-p256-sha256, ml-dsa-65 or both, and nothing else'],
    ['no algorithm at all', {}, 'must name ecdsa-p256-sha256, ml-dsa-65 or both'],
  ])('refuses %s, never repeating the key', (_name, keys, message) => {
    expect(() => parseSignerKeys(JSON.stringify({ 'signer-a': keys }))).toThrow(message);
    expect(() => parseSignerKeys(JSON.stringify({ 'signer-a': keys }))).not.toThrow(/BEGIN|secret-looking-text/);
  });

  it('refuses two signers that hold one ML-DSA key', () => {
    const json = JSON.stringify({ 'signer-a': { 'ml-dsa-65': mlDsaPem(mlA.publicKey) }, 'signer-b': { 'ml-dsa-65': mlDsaPem(mlA.publicKey) } });
    expect(() => parseSignerKeys(json)).toThrow('KNOWLEDGE_SIGNER_KEYS: "signer-a" and "signer-b" hold the same key. Each signer needs a key of their own.');
  });

  it('two signers, each with both signatures, verify', () => {
    expect(check(allFour())).toEqual({ problems: [], signedBy: [a.keyId, b.keyId] });
  });

  it('control: an ML-DSA-only trust list accepts ML-DSA signatures alone, and the ECDSA-only form still reads as before', () => {
    const mlOnly = JSON.stringify({ [a.keyId]: { 'ml-dsa-65': mlDsaPem(mlA.publicKey) }, [b.keyId]: { 'ml-dsa-65': mlDsaPem(mlB.publicKey) } });
    expect(check([mlSignature(a.keyId, mlA.secretKey), mlSignature(b.keyId, mlB.secretKey)], mlOnly)).toEqual({ problems: [], signedBy: [a.keyId, b.keyId] });
    expect(check([signatureBy(a, ID, HASH), signatureBy(b, ID, HASH)], signerKeysJson())).toEqual({ problems: [], signedBy: [a.keyId, b.keyId] });
  });

  it('refuses an ML-DSA signature over other content (one changed byte of the hash)', () => {
    const changed = allFour();
    changed[1] = mlSignature(a.keyId, mlA.secretKey, 'd' + HASH.slice(1));
    expect(check(changed).problems).toEqual(mlDsaRefused(a.keyId));
  });

  it('refuses an ML-DSA signature made with another key', () => {
    const wrongKey = allFour();
    wrongKey[3] = mlSignature(b.keyId, mlA.secretKey);
    expect(check(wrongKey).problems).toEqual(mlDsaRefused(b.keyId));
  });

  it('refuses an ECDSA signature presented as ML-DSA', () => {
    const disguised = allFour();
    disguised[1] = { keyId: a.keyId, algorithm: 'ml-dsa-65' as const, signature: signatureBy(a, ID, HASH).signature };
    expect(check(disguised).problems).toEqual(mlDsaRefused(a.keyId));
  });

  it('with both keys configured, a valid ECDSA signature does not stand in for an invalid or missing ML-DSA one (D3)', () => {
    const invalid = allFour();
    const bytes = Buffer.from(invalid[1]!.signature, 'base64');
    bytes[100] = bytes[100]! ^ 1;
    invalid[1] = { ...invalid[1]!, signature: bytes.toString('base64') };
    expect(check(invalid)).toEqual({
      problems: [
        `f: the ml-dsa-65 signature by "${a.keyId}" does not match this file's content.`,
        `f: "${a.keyId}" must also sign with ml-dsa-65: every algorithm configured for a signer is required.`,
      ],
      signedBy: [],
    });
    const missing = allFour().filter((_, i) => i !== 1);
    expect(check(missing)).toEqual({ problems: [`f: "${a.keyId}" must also sign with ml-dsa-65: every algorithm configured for a signer is required.`], signedBy: [] });
  });

  it('refuses an algorithm the signer has no key for, and the same algorithm twice', () => {
    const mlOnly = JSON.stringify({ [a.keyId]: { 'ml-dsa-65': mlDsaPem(mlA.publicKey) }, [b.keyId]: { 'ml-dsa-65': mlDsaPem(mlB.publicKey) } });
    const unconfigured = check([signatureBy(a, ID, HASH), mlSignature(a.keyId, mlA.secretKey), mlSignature(b.keyId, mlB.secretKey)], mlOnly);
    expect(unconfigured.problems).toEqual([`f: "${a.keyId}" has no ecdsa-p256-sha256 key configured.`]);
    expect(check([...allFour(), mlSignature(b.keyId, mlB.secretKey)]).problems).toEqual([`f: "${b.keyId}" signed more than once with ml-dsa-65.`]);
  });
});
