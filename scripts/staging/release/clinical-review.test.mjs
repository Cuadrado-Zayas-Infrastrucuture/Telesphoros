// Tests for scripts/staging/release/clinical-review.mjs (spec 048). Imported by infrastructure/terraform/guard.test.mjs (`pnpm test:infra`).
// Each test builds a throwaway git history and P-256 keys made here, so no real key, image or release is touched.
// What this cannot prove: that KMS keeps returning DER signatures and base64 SPKI public keys as documented for ECC_NIST_P256 and
// ECDSA_SHA_256 (the same assumption `knowledge:sign` makes), or that the founder runs the step.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import {
  CLINICAL_PATHS,
  REVIEWER_KEY_ID,
  REVIEWER_ML_DSA_ALIAS,
  SCHEMA_V2,
  candidateManifest,
  changedClinicalFiles,
  checkGate,
  exceptionRecord,
  reviewMessage,
  reviewMessageV2,
  reviewRecord,
  reviewRecordV2,
  validReason,
} from './clinical-review.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOTS = [];
after(() => ROOTS.forEach((root) => rmSync(root, { recursive: true, force: true })));

const DIGEST_A = `sha256:${'a'.repeat(64)}`;
const DIGEST_B = `sha256:${'b'.repeat(64)}`;
const running = (digest) => `123456789012.dkr.ecr.us-east-2.amazonaws.com/telesphoros-staging-api@${digest}`;

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** A history: base (released), then the candidate, which changes `files` (path -> content). The note at the candidate names the base. */
function history(files, { noteDigest = DIGEST_A, noteBase } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'clinical-review-'));
  ROOTS.push(repo);
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'test');
  const put = (path, text) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  put('apps/backend/src/services/recommendation-engine/rule.ts', 'export const r = 1;\n');
  put('apps/frontend/src/page.tsx', 'export const p = 1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  for (const [path, text] of Object.entries(files)) put(path, text);
  put('docs/ops/staging-expected.json', `${JSON.stringify({ image: { digest: noteDigest, commit: noteBase ?? base } }, null, 2)}\n`);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'candidate');
  return { repo, base, candidate: git(repo, 'rev-parse', 'HEAD') };
}

const keys = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const kmsPublicKey = (publicKey) => publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const kmsSign = (privateKey, bytes) => sign('sha256', bytes, { key: privateKey, dsaEncoding: 'der' }).toString('base64');
const note = (repo) => readFileSync(join(repo, 'docs/ops/staging-expected.json'), 'utf8');

function gate(h, { record, reviewer, environment = 'staging', image = running(DIGEST_A) } = {}) {
  return checkGate({ repo: h.repo, candidate: h.candidate, noteText: note(h.repo), runningImage: image, record, reviewerKey: reviewer, environment });
}

const CLINICAL_CHANGE = { 'apps/backend/src/services/recommendation-engine/rule.ts': 'export const r = 2;\n' };

test('T-1: only non-clinical files changed passes as "no clinical change", with no record needed', () => {
  const h = history({ 'apps/frontend/src/page.tsx': 'export const p = 2;\n' });
  const result = gate(h);
  assert.deepEqual(result.problems, []);
  assert.equal(result.kind, 'no-clinical-change');
  assert.deepEqual(result.changed, []);
  assert.equal(result.base, h.base);
});

test('T-2: a clinical change with no record is refused', () => {
  const h = history(CLINICAL_CHANGE);
  const result = gate(h);
  assert.equal(result.kind, 'refused');
  assert.match(result.problems.join('\n'), /needs a clinical review record/);
  assert.deepEqual(result.changed, ['apps/backend/src/services/recommendation-engine/rule.ts']);
});

test('T-3: a record signed by the reviewer key over this base and candidate, with the computed list, passes', () => {
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const changed = changedClinicalFiles(h.repo, h.base, h.candidate);
  const record = reviewRecord({ base: h.base, candidate: h.candidate, changed, signature: kmsSign(kevin.privateKey, reviewMessage(h.base, h.candidate)) });
  const result = gate(h, { record, reviewer: kmsPublicKey(kevin.publicKey) });
  assert.deepEqual(result.problems, []);
  assert.equal(result.kind, 'review');
  assert.equal(record.review.keyId, REVIEWER_KEY_ID);
});

test("T-4: a record signed by another key (the founder's) is refused", () => {
  const h = history(CLINICAL_CHANGE);
  const [kevin, jan] = [keys(), keys()];
  const changed = changedClinicalFiles(h.repo, h.base, h.candidate);
  const record = reviewRecord({ base: h.base, candidate: h.candidate, changed, signature: kmsSign(jan.privateKey, reviewMessage(h.base, h.candidate)) });
  const result = gate(h, { record, reviewer: kmsPublicKey(kevin.publicKey) });
  assert.equal(result.kind, 'refused');
  assert.match(result.problems.join('\n'), /does not verify against the reviewer key/);
  // A record that names another key id is refused before any signature is checked.
  const named = { ...record, review: { ...record.review, keyId: 'jan' } };
  assert.match(gate(h, { record: named, reviewer: kmsPublicKey(kevin.publicKey) }).problems.join('\n'), /key id must be "kevin"/);
});

test('T-5: a record for another base or candidate, or with an edited file list, is refused', () => {
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const reviewer = kmsPublicKey(kevin.publicKey);
  const changed = changedClinicalFiles(h.repo, h.base, h.candidate);
  const signed = (base, candidate, list) => reviewRecord({ base, candidate, changed: list, signature: kmsSign(kevin.privateKey, reviewMessage(base, candidate)) });
  const other = 'c'.repeat(40);
  assert.match(gate(h, { record: signed(other, h.candidate, changed), reviewer }).problems.join('\n'), /base/);
  assert.match(gate(h, { record: signed(h.base, other, changed), reviewer }).problems.join('\n'), /candidate/);
  assert.match(gate(h, { record: signed(h.base, h.candidate, []), reviewer }).problems.join('\n'), /changed clinical files/);
  // A valid signature does not carry over to an edited list: the list is compared, not signed.
  const edited = { ...signed(h.base, h.candidate, changed), changed: [...changed, 'knowledge/x.json'] };
  assert.match(gate(h, { record: edited, reviewer }).problems.join('\n'), /changed clinical files/);
});

test('T-6: a signature over the knowledge tag, or over the same lines with another tag, is refused', () => {
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const reviewer = kmsPublicKey(kevin.publicKey);
  const changed = changedClinicalFiles(h.repo, h.base, h.candidate);
  const asKnowledge = Buffer.from(`telesphoros-knowledge/1\n${h.base}\n${h.candidate}`, 'utf8');
  const asOther = Buffer.from(`telesphoros-clinical-review/2\n${h.base}\n${h.candidate}`, 'utf8');
  for (const bytes of [asKnowledge, asOther]) {
    const record = reviewRecord({ base: h.base, candidate: h.candidate, changed, signature: kmsSign(kevin.privateKey, bytes) });
    assert.match(gate(h, { record, reviewer }).problems.join('\n'), /does not verify/);
  }
  assert.equal(reviewMessage(h.base, h.candidate).toString('utf8'), `telesphoros-clinical-review/1\n${h.base}\n${h.candidate}`);
});

test('T-7: a note whose digest is not what runs, or whose base is not an ancestor, is refused', () => {
  const h = history({ 'apps/frontend/src/page.tsx': 'export const p = 2;\n' });
  assert.match(gate(h, { image: running(DIGEST_B) }).problems.join('\n'), /not the image ECS is running/);
  const stranger = history({}, { noteBase: 'd'.repeat(40) });
  assert.match(gate(stranger).problems.join('\n'), /not an ancestor/);
  assert.match(checkGate({ repo: h.repo, candidate: h.candidate, noteText: '{', runningImage: running(DIGEST_A), environment: 'staging' }).problems.join('\n'), /staging-expected\.json/);
});

test('T-8: an exception with a valid reason passes on staging, says so, and is refused on production or with a bad reason', () => {
  const h = history(CLINICAL_CHANGE);
  const changed = changedClinicalFiles(h.repo, h.base, h.candidate);
  const record = exceptionRecord({ base: h.base, candidate: h.candidate, changed, reason: 'Kevin has no signing key yet; synthetic staging only' });
  const staging = gate(h, { record });
  assert.deepEqual(staging.problems, []);
  assert.equal(staging.kind, 'exception');
  assert.match(gate(h, { record, environment: 'production' }).problems.join('\n'), /no exception in production/);
  for (const reason of ['too short', 'x'.repeat(301), 'two\nlines here']) {
    assert.equal(validReason(reason), false, reason);
    assert.match(gate(h, { record: { ...record, exception: { reason } } }).problems.join('\n'), /reason/);
  }
  assert.match(gate(h, { record, environment: 'test' }).problems.join('\n'), /environment/);
});

test('T-9: a review record when the reviewer key is missing is refused, naming the key', () => {
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const changed = changedClinicalFiles(h.repo, h.base, h.candidate);
  const record = reviewRecord({ base: h.base, candidate: h.candidate, changed, signature: kmsSign(kevin.privateKey, reviewMessage(h.base, h.candidate)) });
  assert.match(gate(h, { record }).problems.join('\n'), /alias\/telesphoros-staging-knowledge-signer-kevin/);
  assert.match(gate(h, { record, reviewer: 'not base64 DER' }).problems.join('\n'), /reviewer key/);
});

test('T-11: a change in the genomic profile or the gene modifier lists counts as clinical (specs 044 and 045 live outside services/)', () => {
  for (const path of ['apps/backend/src/genomic-profile/genomic-profile.builder.ts', 'apps/backend/src/gene-modifiers/gene-modifier-set.ts']) {
    const h = history({ [path]: 'export const changed = true;\n' });
    const result = gate(h);
    assert.equal(result.kind, 'refused', path);
    assert.deepEqual(result.changed, [path]);
  }
});

test("T-10: the clinical paths equal CODEOWNERS' clinical block", () => {
  const owners = readFileSync(join(HERE, '../../../.github/CODEOWNERS'), 'utf8').split('\n');
  const start = owners.findIndex((line) => line.startsWith('# Clinical content and logic'));
  assert.notEqual(start, -1, 'CODEOWNERS has no "Clinical content and logic" block');
  const block = [];
  for (const line of owners.slice(start + 1)) {
    if (line.trim() === '' || line.startsWith('#')) break;
    block.push(line.split(/\s+/)[0].replace(/^\//, ''));
  }
  assert.deepEqual([...CLINICAL_PATHS].sort(), block.sort());
});

test('the command: gate writes the no-change record and exits 0; a clinical change without a record exits 1; message prints the bytes', () => {
  const script = join(HERE, 'clinical-review.mjs');
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const quiet = history({ 'apps/frontend/src/page.tsx': 'export const p = 2;\n' });
  const out = mkdtempSync(join(tmpdir(), 'clinical-review-out-'));
  ROOTS.push(out);
  const ok = run(['gate', quiet.repo, quiet.candidate, running(DIGEST_A), out]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(readFileSync(join(out, 'clinical-review.json'), 'utf8')).noClinicalChange, true);
  const changed = history(CLINICAL_CHANGE);
  const out2 = mkdtempSync(join(tmpdir(), 'clinical-review-out-'));
  ROOTS.push(out2);
  const refused = run(['gate', changed.repo, changed.candidate, running(DIGEST_A), out2]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /needs a clinical review record/);
  const message = run(['message', changed.base, changed.candidate]);
  assert.equal(message.status, 0);
  assert.equal(message.stdout, reviewMessage(changed.base, changed.candidate).toString('utf8'));
});

test('the command reads the reviewer key from KMS only for a review record, and a review record from `record` passes the gate', () => {
  const script = join(HERE, 'clinical-review.mjs');
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const bin = mkdtempSync(join(tmpdir(), 'clinical-review-bin-'));
  const out = mkdtempSync(join(tmpdir(), 'clinical-review-out-'));
  ROOTS.push(bin, out);
  const awsLog = join(bin, 'aws.log');
  writeFileSync(join(bin, 'aws'), `#!/bin/sh\necho "$*" >> "${awsLog}"\ncase "$*" in *"get-public-key --key-id alias/telesphoros-staging-knowledge-signer-kevin "*) echo "${kmsPublicKey(kevin.publicKey)}" ;; *"describe-key --key-id ${REVIEWER_ML_DSA_ALIAS} "*) echo "An error occurred (NotFoundException) when calling the DescribeKey operation" >&2; exit 254 ;; *) exit 99 ;; esac\n`, { mode: 0o755 });
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const made = run(['record', h.repo, h.base, h.candidate, kmsSign(kevin.privateKey, reviewMessage(h.base, h.candidate))]);
  assert.equal(made.status, 0, made.stderr);
  writeFileSync(join(out, 'clinical-review.json'), made.stdout);
  const passed = run(['gate', h.repo, h.candidate, running(DIGEST_A), out]);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /reviewed by kevin/);
  assert.match(readFileSync(awsLog, 'utf8'), /kms get-public-key --key-id alias\/telesphoros-staging-knowledge-signer-kevin/);
  // An exception record never asks KMS.
  rmSync(awsLog);
  writeFileSync(join(out, 'clinical-review.json'), run(['exception', h.repo, h.base, h.candidate, 'no reviewer key yet; synthetic staging']).stdout);
  const excepted = run(['gate', h.repo, h.candidate, running(DIGEST_A), out]);
  assert.equal(excepted.status, 0, excepted.stderr);
  assert.match(excepted.stdout, /EXCEPTION/);
  assert.equal(existsSync(awsLog), false);
  assert.equal(run(['gate', h.repo, h.candidate, running(DIGEST_A), out, 'production']).status, 1);
});

// Format 2 (post-quantum plan, slice B, part 2). KMS verifies the ML-DSA signature, so here a stand-in plays KMS: its "ML-DSA key" signs with a
// keyed SHA-256. What these tests prove is that the gate asks KMS about the right bytes and the right signature, and what it does with the answer;
// that KMS's ML-DSA is ML-DSA is AWS's part, checked once on staging.
const fakeMlDsa = (secret) => ({
  sign: (message) => createHash('sha256').update(secret).update(message).digest('base64'),
  verify: (message, signature) => signature === createHash('sha256').update(secret).update(message).digest('base64'),
});
const KEVIN_ML_DSA = 'kevin-ml-dsa';
const present = (secret = KEVIN_ML_DSA) => ({ state: 'present', verify: fakeMlDsa(secret).verify });

/** A format 2 record over this history, signed by `ecdsa` and the stand-in ML-DSA key; the options change what is signed or recorded. */
function recordV2(h, ecdsa, { manifestSha256, signedManifest, mlDsaSecret = KEVIN_ML_DSA } = {}) {
  const manifest = candidateManifest(h.repo, h.candidate).sha256;
  const message = reviewMessageV2(h.base, h.candidate, signedManifest ?? manifest);
  return reviewRecordV2({
    base: h.base,
    candidate: h.candidate,
    manifestSha256: manifestSha256 ?? manifest,
    changed: changedClinicalFiles(h.repo, h.base, h.candidate),
    ecdsaSignature: kmsSign(ecdsa.privateKey, message),
    mlDsaSignature: fakeMlDsa(mlDsaSecret).sign(message),
  });
}
function gateV2(h, record, reviewer, mlDsa = present()) {
  return checkGate({ repo: h.repo, candidate: h.candidate, noteText: note(h.repo), runningImage: running(DIGEST_A), record, reviewerKey: reviewer, environment: 'staging', mlDsa });
}

test('T-12: the manifest lists every file of the candidate by SHA-256, and format 2 signs its hash on a fourth line', () => {
  const h = history({ ...CLINICAL_CHANGE, 'docs/a file with spaces.md': 'x\n' });
  const manifest = candidateManifest(h.repo, h.candidate);
  const lines = manifest.text.trimEnd().split('\n');
  assert.equal(lines.length, git(h.repo, 'ls-tree', '-r', '--full-tree', '--name-only', h.candidate).split('\n').length);
  const rule = readFileSync(join(h.repo, 'apps/backend/src/services/recommendation-engine/rule.ts'));
  assert.ok(lines.includes(`${createHash('sha256').update(rule).digest('hex')} 100644 apps/backend/src/services/recommendation-engine/rule.ts`));
  assert.ok(lines.includes(`${createHash('sha256').update('x\n').digest('hex')} 100644 docs/a file with spaces.md`));
  assert.equal(manifest.sha256, createHash('sha256').update(manifest.text).digest('hex'));
  assert.equal(reviewMessageV2(h.base, h.candidate, manifest.sha256).toString('utf8'), `telesphoros-clinical-review/2\n${h.base}\n${h.candidate}\n${manifest.sha256}`);
  // The content decides it, not the commit: the same tree under another commit has the same manifest, and one changed byte anywhere changes it.
  git(h.repo, 'commit', '-q', '--amend', '-m', 'same tree, another commit');
  assert.equal(candidateManifest(h.repo, git(h.repo, 'rev-parse', 'HEAD')).sha256, manifest.sha256);
  writeFileSync(join(h.repo, 'apps/frontend/src/page.tsx'), 'export const p = 3;\n');
  git(h.repo, 'commit', '-q', '-am', 'one non-clinical byte');
  assert.notEqual(candidateManifest(h.repo, git(h.repo, 'rev-parse', 'HEAD')).sha256, manifest.sha256);
});

test('T-13: a format 2 record signed with both keys passes, and KMS is asked about the format 2 message', () => {
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const record = recordV2(h, kevin);
  const asked = [];
  const verifyAndLog = (message, signature) => {
    asked.push(message.toString('utf8'));
    return fakeMlDsa(KEVIN_ML_DSA).verify(message, signature);
  };
  const result = gateV2(h, record, kmsPublicKey(kevin.publicKey), { state: 'present', verify: verifyAndLog });
  assert.deepEqual(result.problems, []);
  assert.equal(result.kind, 'review');
  assert.equal(record.schema, SCHEMA_V2);
  assert.deepEqual(asked, [reviewMessageV2(h.base, h.candidate, record.manifestSha256).toString('utf8')]);
});

test('T-14: the cutover follows the ML-DSA key (D4): format 1 passes only while it does not exist, format 2 only once it does', () => {
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const reviewer = kmsPublicKey(kevin.publicKey);
  const changed = changedClinicalFiles(h.repo, h.base, h.candidate);
  const v1 = reviewRecord({ base: h.base, candidate: h.candidate, changed, signature: kmsSign(kevin.privateKey, reviewMessage(h.base, h.candidate)) });
  assert.deepEqual(gateV2(h, v1, reviewer, { state: 'absent' }).problems, []);
  assert.match(gateV2(h, v1, reviewer).problems.join('\n'), /must be clinical-review\/2, signed with both keys/);
  assert.match(gateV2(h, recordV2(h, kevin), reviewer, { state: 'absent' }).problems.join('\n'), /KMS has no alias\/telesphoros-staging-knowledge-signer-kevin-ml-dsa/);
  // Not knowing is not "absent": a failed lookup refuses both formats.
  for (const record of [v1, recordV2(h, kevin)]) assert.match(gateV2(h, record, reviewer, { state: 'unknown' }).problems.join('\n'), /could not tell whether KMS has/);
});

test('T-15: format 2 refuses other files, a wrong ML-DSA key, an ECDSA signature as ML-DSA, one bad signature of two, and a missing one', () => {
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const reviewer = kmsPublicKey(kevin.publicKey);
  const problemsOf = (record) => gateV2(h, record, reviewer).problems;
  const span = `${h.base.slice(0, 8)}..${h.candidate.slice(0, 8)}`;
  const baseManifest = candidateManifest(h.repo, h.base).sha256;
  // Other files: the recorded manifest is another tree's, or both signatures are over another tree's manifest.
  assert.match(problemsOf(recordV2(h, kevin, { manifestSha256: baseManifest })).join('\n'), /manifestSha256 is not the SHA-256 manifest/);
  assert.equal(problemsOf(recordV2(h, kevin, { signedManifest: baseManifest })).length, 2);
  // A wrong ML-DSA key: only the ML-DSA signature is refused, and the ECDSA one alone does not carry the review.
  const mlDsaRefused = `the review's ml-dsa-65 signature does not verify against ${REVIEWER_ML_DSA_ALIAS} (KMS Verify) for ${span}`;
  assert.deepEqual(problemsOf(recordV2(h, kevin, { mlDsaSecret: 'jan-ml-dsa' })), [mlDsaRefused]);
  // The ECDSA signature presented in the ML-DSA place.
  const good = recordV2(h, kevin);
  const swapped = structuredClone(good);
  swapped.review.signatures[1].signature = good.review.signatures[0].signature;
  assert.deepEqual(problemsOf(swapped), [mlDsaRefused]);
  // A valid ML-DSA signature beside an ECDSA one by another key.
  const otherEcdsa = structuredClone(good);
  otherEcdsa.review.signatures[0].signature = kmsSign(keys().privateKey, reviewMessageV2(h.base, h.candidate, good.manifestSha256));
  assert.deepEqual(problemsOf(otherEcdsa), [`the review's ecdsa-p256-sha256 signature does not verify against the reviewer key for ${span}`]);
  // One signature only, or the same algorithm twice.
  const one = structuredClone(good);
  one.review.signatures = [good.review.signatures[0]];
  const twice = structuredClone(good);
  twice.review.signatures = [good.review.signatures[0], good.review.signatures[0]];
  for (const record of [one, twice]) assert.match(problemsOf(record).join('\n'), /exactly one ecdsa-p256-sha256 and one ml-dsa-65 signature/);
  assert.deepEqual(problemsOf(good), []); // control
});

test('the command: message-v2 and record-v2 make a record the gate passes, asking KMS Verify with the ML-DSA key over the RAW message', () => {
  const script = join(HERE, 'clinical-review.mjs');
  const h = history(CLINICAL_CHANGE);
  const kevin = keys();
  const bin = mkdtempSync(join(tmpdir(), 'clinical-review-bin-'));
  const out = mkdtempSync(join(tmpdir(), 'clinical-review-out-'));
  ROOTS.push(bin, out);
  const awsLog = join(bin, 'aws.log');
  // A stand-in `aws`: the ECDSA public key, the ML-DSA key's spec, and Verify with the stand-in ML-DSA key. Anything else fails.
  const stub = [
    `#!${process.execPath}`,
    "const fs = require('node:fs');",
    "const crypto = require('node:crypto');",
    'const args = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(awsLog)}, args.join(' ') + '\\n');`,
    'const at = (flag) => args[args.indexOf(flag) + 1];',
    `if (args[1] === 'get-public-key' && at('--key-id') === 'alias/telesphoros-staging-knowledge-signer-kevin') { console.log(${JSON.stringify(kmsPublicKey(kevin.publicKey))}); process.exit(0); }`,
    `if (args[1] === 'describe-key' && at('--key-id') === ${JSON.stringify(REVIEWER_ML_DSA_ALIAS)}) { console.log('ML_DSA_65'); process.exit(0); }`,
    `if (args[1] === 'verify' && at('--key-id') === ${JSON.stringify(REVIEWER_ML_DSA_ALIAS)} && at('--signing-algorithm') === 'ML_DSA_SHAKE_256' && at('--message-type') === 'RAW') {`,
    "  const read = (flag) => fs.readFileSync(at(flag).replace(/^fileb:\\/\\//, ''));",
    `  const expected = crypto.createHash('sha256').update(${JSON.stringify(KEVIN_ML_DSA)}).update(read('--message')).digest();`,
    "  if (expected.equals(read('--signature'))) { console.log('True'); process.exit(0); }",
    "  console.error('An error occurred (KMSInvalidSignatureException) when calling the Verify operation');",
    '  process.exit(254);',
    '}',
    'process.exit(99);',
  ];
  writeFileSync(join(bin, 'aws'), `${stub.join('\n')}\n`, { mode: 0o755 });
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const message = run(['message-v2', h.repo, h.base, h.candidate]);
  assert.equal(message.status, 0, message.stderr);
  assert.equal(message.stdout, reviewMessageV2(h.base, h.candidate, candidateManifest(h.repo, h.candidate).sha256).toString('utf8'));
  const bytes = Buffer.from(message.stdout, 'utf8');
  const made = run(['record-v2', h.repo, h.base, h.candidate, kmsSign(kevin.privateKey, bytes), fakeMlDsa(KEVIN_ML_DSA).sign(bytes)]);
  assert.equal(made.status, 0, made.stderr);
  writeFileSync(join(out, 'clinical-review.json'), made.stdout);
  const passed = run(['gate', h.repo, h.candidate, running(DIGEST_A), out]);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /reviewed by kevin/);
  assert.match(readFileSync(awsLog, 'utf8'), /kms verify --key-id alias\/telesphoros-staging-knowledge-signer-kevin-ml-dsa --region us-east-2 --message-type RAW --signing-algorithm ML_DSA_SHAKE_256/);
  // Defect injection through the command: a wrong ML-DSA signature makes KMS fail the call, and the gate stops.
  const wrong = JSON.parse(made.stdout);
  wrong.review.signatures[1].signature = fakeMlDsa('jan-ml-dsa').sign(bytes);
  writeFileSync(join(out, 'clinical-review.json'), JSON.stringify(wrong));
  const refused = run(['gate', h.repo, h.candidate, running(DIGEST_A), out]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /ml-dsa-65 signature does not verify/);
});
