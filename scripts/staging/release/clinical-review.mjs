// Clinical review before a release (spec 048, audit slice P0-B). image.sh calls `gate` after its clone and identity gates and before it
// pushes anything to ECR: a release whose commit changes a clinical path since the image that runs needs Kevin's signed review, or, on
// staging only, a one-line reason from the founder (an exception, recorded as one). The record goes into the release's facts pull request.
// Usage:
//   node clinical-review.mjs gate CLONE COMMIT RUNNING_IMAGE OUT_DIR [ENVIRONMENT]   exit 0 to go on, 1 to stop; ENVIRONMENT is staging
//   node clinical-review.mjs message BASE COMMIT                 the exact bytes Kevin signs (redirect to a file for `aws kms sign`)
//   node clinical-review.mjs record CLONE BASE COMMIT SIGNATURE  a review record, SIGNATURE being `aws kms sign`'s base64 output
//   node clinical-review.mjs message-v2 CLONE BASE COMMIT        format 2: the bytes Kevin signs with BOTH keys (post-quantum plan, slice B)
//   node clinical-review.mjs record-v2 CLONE BASE COMMIT ECDSA_SIGNATURE ML_DSA_SIGNATURE   a format 2 review record
//   node clinical-review.mjs exception CLONE BASE COMMIT REASON  an exception record (staging only)
// Prints file paths and outcomes, never a key. Tests: clinical-review.test.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMain } from '../is-main.mjs';

/** RC-1: the "Clinical content and logic" paths of .github/CODEOWNERS, kept equal to them by a test. */
export const CLINICAL_PATHS = Object.freeze(['knowledge/', 'packages/cpic-schema/', 'apps/backend/src/services/', 'apps/backend/src/genomic-profile/', 'apps/backend/src/gene-modifiers/', 'tests/clinical_scenarios/', 'docs/clinical-validation/']);
/** D2: the reviewer is the knowledge signer whose key id is `kevin` (spec 033-14 SR-1); no other key approves. */
export const REVIEWER_KEY_ID = 'kevin';
export const REVIEWER_ALIAS = 'alias/telesphoros-staging-knowledge-signer-kevin';
export const SCHEMA = 'clinical-review/1';
/**
 * Post-quantum plan, slice B (decisions D3 and D4): format 2 signs a SHA-256 manifest of the candidate's files as well as the two commit ids,
 * which are SHA-1, and carries two signatures by the reviewer: ECDSA (verified here, as format 1) and ML-DSA-65 (verified by KMS `Verify`, so this
 * script needs no ML-DSA library). Format 2 is required from the first release after the reviewer's ML-DSA key exists in KMS; until then
 * format 1 still passes.
 */
export const SCHEMA_V2 = 'clinical-review/2';
export const REVIEWER_ML_DSA_ALIAS = `${REVIEWER_ALIAS}-ml-dsa`;
export const ECDSA_ALGORITHM = 'ecdsa-p256-sha256';
export const ML_DSA_ALGORITHM = 'ml-dsa-65';
const REGION = 'us-east-2';
const ENVIRONMENTS = ['staging', 'production'];
const SHA = /^[0-9a-f]{40}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** RC-5: what Kevin signs. Its tag is not the knowledge signing tag (`telesphoros-knowledge/1`), so neither signature stands for the other. */
export function reviewMessage(base, candidate) {
  return Buffer.from(`telesphoros-clinical-review/1\n${base}\n${candidate}`, 'utf8');
}

/** Format 2: the same tag family, version 2, and a fourth line, the candidate's manifest hash. */
export function reviewMessageV2(base, candidate, manifestSha256) {
  return Buffer.from(`telesphoros-clinical-review/2\n${base}\n${candidate}\n${manifestSha256}`, 'utf8');
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Every file of the candidate commit, by the SHA-256 of its bytes: one line per file, `<sha256> <mode> <path>`, in the order git lists the
 * tree. Its own SHA-256 is what format 2 signs, so the review binds the content itself, not only SHA-1 object ids. Anything that is not a file
 * (a submodule) is refused, and so is a path with a line break, which would make the manifest ambiguous.
 */
export function candidateManifest(repo, candidate) {
  const listing = execFileSync('git', ['-C', repo, 'ls-tree', '-r', '-z', '--full-tree', candidate], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  const entries = listing
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf('\t');
      const [mode, type, object] = line.slice(0, tab).split(' ');
      return { mode, type, object, path: line.slice(tab + 1) };
    });
  for (const entry of entries) {
    if (entry.type !== 'blob') throw new Error(`the candidate holds a ${entry.type} at ${entry.path}: the manifest covers files only`);
    if (/[\r\n]/.test(entry.path)) throw new Error('the candidate holds a path with a line break: the manifest cannot list it unambiguously');
  }
  const input = entries.map((entry) => `${entry.object}\n`).join('');
  const contents = execFileSync('git', ['-C', repo, 'cat-file', '--batch'], { input, maxBuffer: 1024 * 1024 * 1024 });
  const lines = [];
  let at = 0;
  for (const entry of entries) {
    const end = contents.indexOf(0x0a, at);
    const [object, type, size] = contents.subarray(at, end).toString('utf8').split(' ');
    if (object !== entry.object || type !== 'blob') throw new Error(`git did not return the file ${entry.path}`);
    const start = end + 1;
    lines.push(`${sha256(contents.subarray(start, start + Number(size)))} ${entry.mode} ${entry.path}\n`);
    at = start + Number(size) + 1; // each object is followed by a line feed
  }
  const text = lines.join('');
  return { text, sha256: sha256(text), files: entries.length };
}

/** RC-6: the exception's reason, as for the unsigned-image reason: one line of 10 to 300 characters. */
export function validReason(text) {
  return typeof text === 'string' && !/[\r\n]/.test(text) && text.trim().length >= 10 && text.length <= 300;
}

/** The clinical files that differ between two commits, sorted; renames count on both sides. */
export function changedClinicalFiles(repo, base, candidate) {
  const out = execFileSync('git', ['-C', repo, 'diff', '--name-only', '--no-renames', '-z', base, candidate, '--', ...CLINICAL_PATHS], { encoding: 'utf8' });
  return out.split('\0').filter(Boolean).sort();
}

export function reviewRecord({ base, candidate, changed, signature }) {
  return { schema: SCHEMA, base, candidate, changed: [...changed], review: { keyId: REVIEWER_KEY_ID, signature } };
}

export function reviewRecordV2({ base, candidate, manifestSha256, changed, ecdsaSignature, mlDsaSignature }) {
  const signatures = [
    { algorithm: ECDSA_ALGORITHM, signature: ecdsaSignature },
    { algorithm: ML_DSA_ALGORITHM, signature: mlDsaSignature },
  ];
  return { schema: SCHEMA_V2, base, candidate, manifestSha256, changed: [...changed], review: { keyId: REVIEWER_KEY_ID, signatures } };
}

export function exceptionRecord({ base, candidate, changed, reason }) {
  return { schema: SCHEMA, base, candidate, changed: [...changed], exception: { reason } };
}

function isAncestor(repo, base, candidate) {
  try {
    execFileSync('git', ['-C', repo, 'merge-base', '--is-ancestor', base, candidate], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** RC-2: the base is the commit of the image that runs, read from the note and checked against what ECS runs. */
function baseFrom(noteText, runningImage, repo, candidate) {
  let note;
  try {
    note = JSON.parse(noteText);
  } catch {
    return { problem: 'docs/ops/staging-expected.json is not JSON at this commit' };
  }
  const { digest, commit } = note?.image ?? {};
  if (!DIGEST.test(digest ?? '') || !SHA.test(commit ?? '')) return { problem: 'docs/ops/staging-expected.json has no image.digest and image.commit at this commit' };
  const runningDigest = String(runningImage ?? '').split('@')[1];
  if (runningDigest !== digest) return { problem: `docs/ops/staging-expected.json names image ${digest.slice(7, 19)}, which is not the image ECS is running (${(runningDigest ?? 'none').slice(7, 19)}): update the note first` };
  if (!isAncestor(repo, commit, candidate)) return { problem: `the running image's commit ${commit.slice(0, 8)} is not an ancestor of ${candidate.slice(0, 8)}` };
  return { base: commit };
}

function reviewerKeyFrom(base64) {
  try {
    return createPublicKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'spki' });
  } catch {
    return undefined;
  }
}

function ecdsaVerifies(key, message, signatureBase64) {
  try {
    return verify('sha256', message, key, Buffer.from(String(signatureBase64 ?? ''), 'base64'));
  } catch {
    return false;
  }
}

/** Format 2's review: the manifest, then exactly one ECDSA and one ML-DSA signature, both over the format 2 message. Every failure is listed. */
function checkReviewV2({ repo, base, candidate, record, key, mlDsa }) {
  let manifest;
  try {
    manifest = candidateManifest(repo, candidate);
  } catch (error) {
    return [`the candidate's manifest could not be built: ${error.message}`];
  }
  if (record.manifestSha256 !== manifest.sha256) return [`the record's manifestSha256 is not the SHA-256 manifest of ${candidate.slice(0, 8)}'s ${manifest.files} files`];
  const signatures = record.review.signatures;
  const algorithms = Array.isArray(signatures) ? signatures.map((s) => s?.algorithm).sort() : [];
  if (JSON.stringify(algorithms) !== JSON.stringify([ECDSA_ALGORITHM, ML_DSA_ALGORITHM])) {
    return [`a ${SCHEMA_V2} review holds exactly one ${ECDSA_ALGORITHM} and one ${ML_DSA_ALGORITHM} signature`];
  }
  const message = reviewMessageV2(base, candidate, manifest.sha256);
  const of = (algorithm) => signatures.find((s) => s.algorithm === algorithm).signature;
  const problems = [];
  const span = `${base.slice(0, 8)}..${candidate.slice(0, 8)}`;
  if (!ecdsaVerifies(key, message, of(ECDSA_ALGORITHM))) problems.push(`the review's ${ECDSA_ALGORITHM} signature does not verify against the reviewer key for ${span}`);
  if (!mlDsa.verify(message, String(of(ML_DSA_ALGORITHM) ?? ''))) problems.push(`the review's ${ML_DSA_ALGORITHM} signature does not verify against ${REVIEWER_ML_DSA_ALIAS} (KMS Verify) for ${span}`);
  return problems;
}

/**
 * The whole decision, without side effects. `record` is the parsed clinical-review.json, or undefined; `reviewerKey` is the base64 SPKI
 * public key KMS returns for REVIEWER_ALIAS, or undefined when there is none. `mlDsa` says whether KMS has the reviewer's ML-DSA key
 * (`state`: `absent`, `present` or `unknown`; absent when not given) and checks an ML-DSA signature (`verify(message, signatureBase64)`,
 * KMS `Verify` in the command). Returns the kind (`no-clinical-change`, `review`, `exception`, or `refused`), the problems, the changed
 * clinical files and the base.
 */
export function checkGate({ repo, candidate, noteText, runningImage, record, reviewerKey, environment, mlDsa = { state: 'absent' } }) {
  const refused = (problems, extra = {}) => ({ kind: 'refused', problems, changed: [], ...extra });
  if (!ENVIRONMENTS.includes(environment)) return refused([`environment must be one of ${ENVIRONMENTS.join(', ')}`]);
  if (!SHA.test(candidate ?? '')) return refused(['the candidate must be a full 40-character commit id']);
  const { base, problem } = baseFrom(noteText, runningImage, repo, candidate);
  if (problem) return refused([problem]);
  const changed = changedClinicalFiles(repo, base, candidate);
  if (changed.length === 0 && (record === undefined || record.noClinicalChange === true)) return { kind: 'no-clinical-change', problems: [], changed, base };
  const at = { changed, base };
  if (record === undefined) return refused([`${changed.length} clinical file(s) changed since ${base.slice(0, 8)}: the release needs a clinical review record (clinical-review.json)`], at);
  const problems = [];
  if (record.schema !== SCHEMA && record.schema !== SCHEMA_V2) problems.push(`the record's schema must be ${SCHEMA} or ${SCHEMA_V2}`);
  if (record.base !== base) problems.push(`the record's base is not ${base.slice(0, 8)}, the commit of the running image`);
  if (record.candidate !== candidate) problems.push(`the record's candidate is not ${candidate.slice(0, 8)}`);
  if (JSON.stringify(record.changed) !== JSON.stringify(changed)) problems.push('the record\'s changed clinical files are not the ones that changed');
  const hasReview = record.review !== undefined;
  const hasException = record.exception !== undefined;
  if (hasReview === hasException) problems.push('the record must hold a review or an exception, not both or neither');
  if (hasException) {
    if (environment !== 'staging') problems.push('there is no exception in production: the release needs the review');
    if (!validReason(record.exception?.reason)) problems.push('the exception reason must be one line of 10 to 300 characters');
  }
  if (hasReview) {
    const v2 = record.schema === SCHEMA_V2;
    if (record.review.keyId !== REVIEWER_KEY_ID) problems.push(`the review's key id must be "${REVIEWER_KEY_ID}"`);
    else if (mlDsa.state === 'unknown') problems.push(`could not tell whether KMS has ${REVIEWER_ML_DSA_ALIAS} (check the AWS credentials): the review cannot be checked`);
    else if (!v2 && mlDsa.state === 'present') problems.push(`the reviewer has an ML-DSA key (${REVIEWER_ML_DSA_ALIAS}): a review must be ${SCHEMA_V2}, signed with both keys`);
    else if (v2 && mlDsa.state !== 'present') problems.push(`a ${SCHEMA_V2} review needs the reviewer's ML-DSA key, and KMS has no ${REVIEWER_ML_DSA_ALIAS}`);
    else if (reviewerKey === undefined) problems.push(`no reviewer key: KMS has no ${REVIEWER_ALIAS} (name the signers, then apply), or use the exception on staging`);
    else {
      const key = reviewerKeyFrom(reviewerKey);
      if (!key) problems.push('the reviewer key is not a base64 SPKI public key');
      else if (v2) problems.push(...checkReviewV2({ repo, base, candidate, record, key, mlDsa }));
      else if (!ecdsaVerifies(key, reviewMessage(base, candidate), record.review.signature)) {
        problems.push(`the review's signature does not verify against the reviewer key for ${base.slice(0, 8)}..${candidate.slice(0, 8)}`);
      }
    }
  }
  if (problems.length > 0) return refused(problems, at);
  return { kind: hasReview ? 'review' : 'exception', problems: [], changed, base };
}

function readNote(clone) {
  const path = join(clone, 'docs/ops/staging-expected.json');
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

/** The reviewer's public key from KMS, only when a review must be checked; undefined when the alias does not exist. */
function fetchReviewerKey() {
  try {
    return execFileSync('aws', ['kms', 'get-public-key', '--key-id', REVIEWER_ALIAS, '--region', REGION, '--query', 'PublicKey', '--output', 'text'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Whether KMS has the reviewer's ML-DSA-65 key. Only a NotFound answer means absent; any other failure is unknown, and refuses a review. */
function mlDsaKeyState() {
  const out = spawnSync('aws', ['kms', 'describe-key', '--key-id', REVIEWER_ML_DSA_ALIAS, '--region', REGION, '--query', 'KeyMetadata.KeySpec', '--output', 'text'], {
    encoding: 'utf8',
  });
  if (out.status === 0 && out.stdout.trim() === 'ML_DSA_65') return 'present';
  if (out.status !== 0 && /NotFoundException/.test(out.stderr ?? '')) return 'absent';
  return 'unknown';
}

/** KMS `Verify` with the reviewer's ML-DSA key: valid only when the call succeeds and KMS says so. An invalid signature makes KMS fail the call. */
function kmsVerifiesMlDsa(message, signatureBase64) {
  const dir = mkdtempSync(join(tmpdir(), 'clinical-review-verify-'));
  try {
    writeFileSync(join(dir, 'message'), message);
    writeFileSync(join(dir, 'signature'), Buffer.from(signatureBase64, 'base64'));
    const args = ['kms', 'verify', '--key-id', REVIEWER_ML_DSA_ALIAS, '--region', REGION, '--message-type', 'RAW', '--signing-algorithm', 'ML_DSA_SHAKE_256'];
    const files = ['--message', `fileb://${join(dir, 'message')}`, '--signature', `fileb://${join(dir, 'signature')}`];
    const out = spawnSync('aws', [...args, ...files, '--query', 'SignatureValid', '--output', 'text'], { encoding: 'utf8' });
    return out.status === 0 && out.stdout.trim().toLowerCase() === 'true';
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function gateCommand([clone, candidate, runningImage, outDir, environment = 'staging']) {
  const path = join(outDir ?? '', 'clinical-review.json');
  let record;
  if (existsSync(path)) {
    try {
      record = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      console.error(`clinical review: ${path} is not JSON`);
      return 1;
    }
  }
  const reviewing = record?.review !== undefined;
  const reviewerKey = reviewing ? fetchReviewerKey() : undefined;
  const mlDsa = reviewing ? { state: mlDsaKeyState(), verify: kmsVerifiesMlDsa } : undefined;
  const result = checkGate({ repo: clone, candidate, noteText: readNote(clone), runningImage, record, reviewerKey, environment, mlDsa });
  if (result.kind === 'refused') {
    for (const problem of result.problems) console.error(`clinical review: ${problem}`);
    for (const file of result.changed) console.error(`  changed: ${file}`);
    return 1;
  }
  if (result.kind === 'no-clinical-change' && record === undefined) {
    writeFileSync(path, `${JSON.stringify({ schema: SCHEMA, base: result.base, candidate, changed: [], noClinicalChange: true }, null, 2)}\n`);
  }
  const what = { 'no-clinical-change': 'no clinical change', review: `reviewed by ${REVIEWER_KEY_ID}`, exception: 'EXCEPTION, without the review (staging only)' }[result.kind];
  console.log(`clinical review: ${what} since ${result.base.slice(0, 8)} (${result.changed.length} clinical file(s)); record ${path}`);
  return 0;
}

function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'gate' && rest.length >= 4) return gateCommand(rest);
  if (command === 'message' && rest.length === 2 && rest.every((s) => SHA.test(s))) {
    process.stdout.write(reviewMessage(rest[0], rest[1]));
    return 0;
  }
  if (command === 'message-v2' && rest.length === 3 && SHA.test(rest[1]) && SHA.test(rest[2])) {
    const [clone, base, candidate] = rest;
    process.stdout.write(reviewMessageV2(base, candidate, candidateManifest(clone, candidate).sha256));
    return 0;
  }
  if (command === 'record-v2' && rest.length === 5 && SHA.test(rest[1]) && SHA.test(rest[2])) {
    const [clone, base, candidate, ecdsaSignature, mlDsaSignature] = rest;
    const changed = changedClinicalFiles(clone, base, candidate);
    const record = reviewRecordV2({ base, candidate, manifestSha256: candidateManifest(clone, candidate).sha256, changed, ecdsaSignature, mlDsaSignature });
    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
    return 0;
  }
  if ((command === 'record' || command === 'exception') && rest.length === 4 && SHA.test(rest[1]) && SHA.test(rest[2])) {
    const [clone, base, candidate, value] = rest;
    const changed = changedClinicalFiles(clone, base, candidate);
    if (command === 'exception' && !validReason(value)) {
      console.error('the exception reason must be one line of 10 to 300 characters');
      return 1;
    }
    const record = command === 'record' ? reviewRecord({ base, candidate, changed, signature: value }) : exceptionRecord({ base, candidate, changed, reason: value });
    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
    return 0;
  }
  console.error(
    'usage: clinical-review.mjs gate CLONE COMMIT RUNNING_IMAGE OUT_DIR [staging|production] | message BASE COMMIT | record CLONE BASE COMMIT SIGNATURE' +
      ' | message-v2 CLONE BASE COMMIT | record-v2 CLONE BASE COMMIT ECDSA_SIGNATURE ML_DSA_SIGNATURE | exception CLONE BASE COMMIT REASON',
  );
  return 2;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
