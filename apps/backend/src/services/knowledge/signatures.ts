import { createPublicKey, KeyObject, verify } from 'node:crypto';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { KNOWLEDGE_ML_DSA_ALGORITHM, KNOWLEDGE_SIGNATURE_ALGORITHM, type KnowledgeSignatureAlgorithm, type SignableKnowledgeFile } from '@telesphoros/cpic-schema';

/**
 * Two-person sign-off for real knowledge (audit CLIN-01). A reviewed real file loads under the production rules only with valid signatures from at
 * least two distinct signers whose public keys are configured where the process runs (`KNOWLEDGE_SIGNER_KEYS`), never read from the repository:
 * write access to the knowledge files is then not enough to sign them.
 *
 * A signer holds a P-256 key, an ML-DSA-65 key, or both (post-quantum plan, slice B). With both configured, a signer counts only when BOTH of their
 * signatures verify (decision D3): neither algorithm alone stands for them while the other is still trusted.
 */
export interface SignerKeySet {
  readonly ecdsa?: KeyObject;
  /** The raw 1952-byte ML-DSA-65 public key. Node 22's crypto cannot read ML-DSA keys, so it is kept as bytes for the verifier. */
  readonly mlDsa?: Uint8Array;
}
/** A P-256 key alone (the form before ML-DSA), or a signer's set of keys. */
export type SignerKey = KeyObject | SignerKeySet;
export type SignerKeys = ReadonlyMap<string, SignerKey>;

export const REQUIRED_SIGNERS = 2;
const MAX_SIGNERS = 20;
const KEY_ID = /^[a-z0-9][a-z0-9-]{1,62}$/;
const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
/**
 * The DER that starts every ML-DSA-65 SubjectPublicKeyInfo (what KMS `GetPublicKey` returns for an `ML_DSA_65` key): SEQUENCE, the
 * AlgorithmIdentifier with OID 2.16.840.1.101.3.4.3.18 and no parameters, then a BIT STRING of the 1952-byte key.
 */
const ML_DSA_65_SPKI_PREFIX = Buffer.from('308207b2300b0609608648016503040312038207a100', 'hex');

export class SignerKeysError extends Error {}

/**
 * The exact bytes a signer signs: a fixed tag (so the signature means nothing elsewhere), the file id (so it cannot be moved onto another file) and the
 * file's `contentSha256` (so any edit to the content voids it).
 */
export function signingMessage(fileId: string, contentSha256: string): Buffer {
  return Buffer.from(`telesphoros-knowledge/1\n${fileId}\n${contentSha256}`, 'utf8');
}

/**
 * What makes two entries the same key: the public point itself, not the text or bytes it arrived in. One key can be written more than one way (point
 * compressed or not, or as the private half it is derived from), so comparing the encodings would let one key pass as two. An ML-DSA key has one
 * encoding, its raw bytes.
 */
function keyIdentity(key: KeyObject): string {
  const { kty, crv, x, y, n, e } = key.export({ format: 'jwk' });
  return JSON.stringify([kty, crv, x, y, n, e]);
}
const mlDsaIdentity = (key: Uint8Array): string => `ml-dsa-65:${Buffer.from(key).toString('hex')}`;

const asSet = (key: SignerKey): SignerKeySet => (key instanceof KeyObject ? { ecdsa: key } : key);

/** The algorithms a signer must sign with: every one they have a key for. */
function algorithmsOf(set: SignerKeySet): KnowledgeSignatureAlgorithm[] {
  const algorithms: KnowledgeSignatureAlgorithm[] = [];
  if (set.ecdsa) algorithms.push(KNOWLEDGE_SIGNATURE_ALGORITHM);
  if (set.mlDsa) algorithms.push(KNOWLEDGE_ML_DSA_ALGORITHM);
  return algorithms;
}

function identityFor(set: SignerKeySet, algorithm: KnowledgeSignatureAlgorithm): string | undefined {
  if (algorithm === KNOWLEDGE_SIGNATURE_ALGORITHM) return set.ecdsa && keyIdentity(set.ecdsa);
  return set.mlDsa && mlDsaIdentity(set.mlDsa);
}

function ecdsaKey(keyId: string, pem: unknown): KeyObject {
  let key: KeyObject;
  try {
    if (typeof pem !== 'string') throw new Error('not a string');
    key = createPublicKey(pem);
  } catch {
    // intentional: the parser's message can quote the key text
    throw new SignerKeysError(`KNOWLEDGE_SIGNER_KEYS: the key for "${keyId}" is not a PEM public key.`);
  }
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new SignerKeysError(`KNOWLEDGE_SIGNER_KEYS: the key for "${keyId}" is not a P-256 key.`);
  }
  return key;
}

/** The raw ML-DSA-65 key inside a DER SubjectPublicKeyInfo (what KMS `GetPublicKey` returns), read by its exact layout; undefined when it is not one. */
export function mlDsaKeyFromSpki(der: Uint8Array): Uint8Array | undefined {
  const bytes = Buffer.from(der);
  const prefix = ML_DSA_65_SPKI_PREFIX;
  if (bytes.length !== prefix.length + ML_DSA_65_PUBLIC_KEY_BYTES || !bytes.subarray(0, prefix.length).equals(prefix)) return undefined;
  return new Uint8Array(bytes.subarray(prefix.length));
}

/** Pure ML-DSA-65 with an empty context, as KMS signs a RAW message with `ML_DSA_SHAKE_256`. A malformed signature does not verify. */
export function verifyMlDsa(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    return ml_dsa65.verify(signature, message, publicKey);
  } catch {
    // intentional: a signature of the wrong length or shape is one that does not verify
    return false;
  }
}

/** An ML-DSA-65 SPKI PEM public key. */
function mlDsaKey(keyId: string, pem: unknown): Uint8Array {
  const body = typeof pem === 'string' ? /^\s*-----BEGIN PUBLIC KEY-----([A-Za-z0-9+/=\s]+)-----END PUBLIC KEY-----\s*$/.exec(pem)?.[1] : undefined;
  const key = body === undefined ? undefined : mlDsaKeyFromSpki(Buffer.from(body.replace(/\s/g, ''), 'base64'));
  if (key === undefined) {
    throw new SignerKeysError(`KNOWLEDGE_SIGNER_KEYS: the ${KNOWLEDGE_ML_DSA_ALGORITHM} key for "${keyId}" is not an ML-DSA-65 PEM public key.`);
  }
  return key;
}

/** One trust-list entry: a PEM string (a P-256 key, the form before ML-DSA), or an object of algorithm to PEM public key. */
function signerKeySet(keyId: string, value: unknown): SignerKeySet {
  if (typeof value === 'string') return { ecdsa: ecdsaKey(keyId, value) };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new SignerKeysError(`KNOWLEDGE_SIGNER_KEYS: the key for "${keyId}" is not a PEM public key, nor an object of algorithm to PEM public key.`);
  }
  const byAlgorithm = value as Record<string, unknown>;
  const names = Object.keys(byAlgorithm);
  if (names.length === 0 || names.some((name) => name !== KNOWLEDGE_SIGNATURE_ALGORITHM && name !== KNOWLEDGE_ML_DSA_ALGORITHM)) {
    const allowed = `${KNOWLEDGE_SIGNATURE_ALGORITHM}, ${KNOWLEDGE_ML_DSA_ALGORITHM} or both`;
    throw new SignerKeysError(`KNOWLEDGE_SIGNER_KEYS: the keys for "${keyId}" must name ${allowed}, and nothing else.`);
  }
  return {
    ...(names.includes(KNOWLEDGE_SIGNATURE_ALGORITHM) ? { ecdsa: ecdsaKey(keyId, byAlgorithm[KNOWLEDGE_SIGNATURE_ALGORITHM]) } : {}),
    ...(names.includes(KNOWLEDGE_ML_DSA_ALGORITHM) ? { mlDsa: mlDsaKey(keyId, byAlgorithm[KNOWLEDGE_ML_DSA_ALGORITHM]) } : {}),
  };
}

/**
 * `KNOWLEDGE_SIGNER_KEYS`: a JSON object of key id to either an SPKI PEM P-256 public key, or an object of algorithm (`ecdsa-p256-sha256`,
 * `ml-dsa-65`) to SPKI PEM public key. Each signer has keys of their own. Errors name the key id, never the key.
 */
export function parseSignerKeys(json: string | undefined): SignerKeys {
  if (json === undefined || json.trim() === '') return new Map();
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    // intentional: JSON.parse messages quote the input
    throw new SignerKeysError('KNOWLEDGE_SIGNER_KEYS is not valid JSON.');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new SignerKeysError('KNOWLEDGE_SIGNER_KEYS must be a JSON object of key id to PEM public key.');
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length > MAX_SIGNERS) throw new SignerKeysError(`KNOWLEDGE_SIGNER_KEYS lists more than ${MAX_SIGNERS} signers.`);
  const keys = new Map<string, SignerKeySet>();
  const holders = new Map<string, string>();
  for (const [keyId, value] of entries) {
    if (!KEY_ID.test(keyId)) throw new SignerKeysError('KNOWLEDGE_SIGNER_KEYS has a key id that is not a short lower-case id.');
    const set = signerKeySet(keyId, value);
    // Two ids on one key would let one person pass as the two signers the rule asks for.
    for (const algorithm of algorithmsOf(set)) {
      const identity = identityFor(set, algorithm)!;
      const holder = holders.get(identity);
      if (holder !== undefined) throw new SignerKeysError(`KNOWLEDGE_SIGNER_KEYS: "${holder}" and "${keyId}" hold the same key. Each signer needs a key of their own.`);
      holders.set(identity, keyId);
    }
    keys.set(keyId, set);
  }
  return keys;
}

function verifies(set: SignerKeySet, algorithm: KnowledgeSignatureAlgorithm, message: Buffer, signatureBase64: string): boolean {
  const signature = Buffer.from(signatureBase64, 'base64');
  try {
    if (algorithm === KNOWLEDGE_SIGNATURE_ALGORITHM) return set.ecdsa !== undefined && verify('sha256', message, { key: set.ecdsa, dsaEncoding: 'der' }, signature);
    return set.mlDsa !== undefined && verifyMlDsa(set.mlDsa, message, signature);
  } catch {
    // intentional: a malformed signature is a signature that does not verify
    return false;
  }
}

/**
 * What stops a reviewed real file from loading under the production rules, one line each, and the signers that did verify. `contentSha256` is the
 * hash the loader recomputed from the content, not the one the file states. A signer counts only when every algorithm they have a key for verified.
 */
export function checkSignatures(path: string, file: SignableKnowledgeFile, contentSha256: string, keys: SignerKeys): { problems: string[]; signedBy: string[] } {
  if (file.review.status !== 'reviewed') return { problems: [], signedBy: [] };
  if (keys.size === 0) return { problems: [`${path}: no signer keys are configured (KNOWLEDGE_SIGNER_KEYS), so its signatures cannot be checked.`], signedBy: [] };
  const problems: string[] = [];
  const verified = new Map<string, Set<KnowledgeSignatureAlgorithm>>();
  // Which signer each verified key belongs to. Checked here as well as in the parser: a caller can hand this function a trust list it built itself.
  const holders = new Map<string, string>();
  const message = signingMessage(file.id, contentSha256);
  for (const entry of file.review.signatures ?? []) {
    const configured = keys.get(entry.keyId);
    if (configured === undefined) {
      problems.push(`${path}: "${entry.keyId}" is not a configured signer.`);
      continue;
    }
    const set = asSet(configured);
    // The ECDSA wording is the one these lines had before ML-DSA, so existing records and alerts read the same.
    const ecdsa = entry.algorithm === KNOWLEDGE_SIGNATURE_ALGORITHM;
    const done = verified.get(entry.keyId) ?? new Set<KnowledgeSignatureAlgorithm>();
    if (done.has(entry.algorithm)) {
      problems.push(`${path}: "${entry.keyId}" signed more than once${ecdsa ? '' : ` with ${entry.algorithm}`}.`);
      continue;
    }
    const identity = identityFor(set, entry.algorithm);
    if (identity === undefined) {
      problems.push(`${path}: "${entry.keyId}" has no ${entry.algorithm} key configured.`);
      continue;
    }
    if (!verifies(set, entry.algorithm, message, entry.signature)) {
      problems.push(`${path}: the ${ecdsa ? '' : `${entry.algorithm} `}signature by "${entry.keyId}" does not match this file's content.`);
      continue;
    }
    const holder = holders.get(identity);
    if (holder !== undefined && holder !== entry.keyId) {
      problems.push(`${path}: "${holder}" and "${entry.keyId}" hold the same key, so they count as one signer.`);
      continue;
    }
    holders.set(identity, entry.keyId);
    done.add(entry.algorithm);
    verified.set(entry.keyId, done);
  }
  const signedBy: string[] = [];
  for (const [keyId, done] of verified) {
    // Decision D3: while a signer has both keys, both signatures are required; one alone does not make them a signer.
    const missing = algorithmsOf(asSet(keys.get(keyId)!)).filter((algorithm) => !done.has(algorithm));
    if (missing.length > 0) problems.push(`${path}: "${keyId}" must also sign with ${missing.join(' and ')}: every algorithm configured for a signer is required.`);
    else signedBy.push(keyId);
  }
  if (problems.length === 0 && signedBy.length < REQUIRED_SIGNERS) {
    problems.push(`${path}: needs valid signatures from ${REQUIRED_SIGNERS} distinct signers; has ${signedBy.length}.`);
  }
  return { problems, signedBy: problems.length === 0 ? signedBy.sort() : [] };
}
