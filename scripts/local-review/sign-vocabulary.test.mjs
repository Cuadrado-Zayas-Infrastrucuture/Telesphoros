import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PATHS,
  checkSafetyText,
  loadMarkdownDoc,
  signGlossaryEntries,
  signHelpItems,
  signMarkdownDoc,
  unsignGlossaryEntries,
  unsignHelpItems,
  unsignMarkdownDoc,
  validateSigners,
  verifyWorkspace,
} from './sign-vocabulary-core.mjs';
import { createSigningServer, runCli } from './sign-vocabulary.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const SIGNERS = [
  { name: 'Synthetic Pharmacist Alpha', role: 'Pharmacist (PharmD)', date: '2026-12-09' },
  { name: 'Synthetic Pharmacist Beta', role: 'Pharmacist (PharmD)', date: '2026-12-09' },
];

function createTempRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'telesphoros-sign-vocab-'));
  const relPaths = [
    DEFAULT_PATHS.glossary,
    DEFAULT_PATHS.help,
    ...DEFAULT_PATHS.amendments.map((a) => a.relPath),
    ...DEFAULT_PATHS.validations.map((v) => v.relPath),
  ];
  for (const rel of relPaths) {
    const src = join(REPO_ROOT, rel);
    const dst = join(dir, rel);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst);
  }
  return dir;
}

describe('sign-vocabulary-core validation rules', () => {
  it('requires at least one pharmacist with a valid ISO date, and rejects duplicate signers', () => {
    assert.equal(validateSigners([]).valid, false);
    assert.equal(validateSigners([SIGNERS[0]]).valid, true);
    assert.equal(validateSigners([SIGNERS[0], { ...SIGNERS[0], name: '  synthetic   pharmacist alpha ' }]).valid, false);
    assert.equal(validateSigners([SIGNERS[0], { ...SIGNERS[1], date: '2026-02-30' }]).valid, false);
    assert.equal(validateSigners(SIGNERS).valid, true);
  });

  it('blocks reassurance words, HTML markup, and links', () => {
    assert.ok(checkSafetyText('This medication is safe to take.', 'help').length > 0);
    assert.ok(checkSafetyText('There is no interaction here.', 'glossary').length > 0);
    assert.ok(checkSafetyText('Result is all clear and normal.', 'amendment').length > 0);
    assert.ok(checkSafetyText('See https://example.org for details.', 'help').length > 0);
    assert.ok(checkSafetyText('<b>Bold</b> text.', 'glossary').length > 0);
    assert.deepEqual(
      checkSafetyText('The report lists multiple possible allele combinations for this gene that lead to different guideline recommendations.', 'amendment'),
      [],
    );
    // Signed anti-reassurance wording warns against false reassurance; it is not reassurance.
    assert.deepEqual(
      checkSafetyText('Holding is a safety stop—it does not mean the medication is safe, and it does not mean it is unsafe.', 'glossary'),
      [],
    );
  });
});

describe('markdown amendment & clinical validation sign-off', () => {
  it('signs, embeds verifiable SHA-256 digest, detects post-sign tampering, and reverts cleanly', () => {
    const tmp = createTempRepo();
    try {
      const signed = signMarkdownDoc(tmp, {
        docId: 'vocabulary-amendment',
        signers: SIGNERS,
        notes: 'Reviewed wording for zero-reassurance compliance.',
      });
      assert.match(signed.contentSha256, /^sha256:[0-9a-f]{64}$/);

      const loaded = loadMarkdownDoc(tmp, 'vocabulary-amendment');
      assert.equal(loaded.status, 'signed');
      assert.deepEqual(loaded.verificationErrors, []);
      assert.equal(loaded.proposedCodes.length, 2);
      assert.match(loaded.markdown, /- \[x\] Founder \(PharmD\) wording review & approval — Synthetic Pharmacist Alpha/);
      assert.match(loaded.markdown, /- \[x\] Co-founder \(PharmD\) wording review & approval — Synthetic Pharmacist Beta/);
      assert.equal(verifyWorkspace(tmp).valid, true);

      // Tampering with clinical wording after signing must fail verification
      const tampered = loaded.markdown.replace('Active medications include both an inhibitor', 'Active medications include an inhibitor');
      writeFileSync(loaded.filePath, tampered, 'utf8');
      const afterTamper = verifyWorkspace(tmp);
      assert.equal(afterTamper.valid, false);
      assert.ok(afterTamper.errors.some((e) => e.includes('Content changed after sign-off')));

      // Reverting restores draft state
      unsignMarkdownDoc(tmp, { docId: 'vocabulary-amendment' });
      const reverted = loadMarkdownDoc(tmp, 'vocabulary-amendment');
      assert.equal(reverted.status, 'draft');
      assert.equal(reverted.signoff, null);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('signs clinical validation notes and updates PharmD checklist lines', () => {
    const tmp = createTempRepo();
    try {
      signMarkdownDoc(tmp, { docId: 'validation-phenoconversion', signers: SIGNERS });
      const loaded = loadMarkdownDoc(tmp, 'validation-phenoconversion');
      assert.equal(loaded.status, 'signed');
      assert.match(loaded.markdown, /- \[x\] \*\*Founder \(PharmD\):\*\* Synthetic Pharmacist Alpha/);
      assert.match(loaded.markdown, /- \[x\] \*\*Co-founder \(PharmD\):\*\* Synthetic Pharmacist Beta/);
      assert.equal(verifyWorkspace(tmp).valid, true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('glossary & help-content signing', () => {
  it('signs and reverts glossary entries with one pharmacist while blocking reassurance wording', () => {
    const tmp = createTempRepo();
    try {
      assert.throws(() => signGlossaryEntries(tmp, { ids: ['cpic'], signers: [] }), /at least one pharmacist/i);
      assert.throws(
        () => signGlossaryEntries(tmp, { ids: ['cpic'], signers: SIGNERS, edits: { cpic: { body: 'This result is safe.' } } }),
        /reassurance/i,
      );

      const res = signGlossaryEntries(tmp, {
        ids: ['cpic', 'phenotype'],
        signers: [SIGNERS[0]],
        edits: { cpic: { reviewedAgainst: ['CPIC Term Standardization 2016'] } },
      });
      assert.deepEqual(res.updatedIds, ['cpic', 'phenotype']);
      assert.equal(verifyWorkspace(tmp).valid, true);

      const raw = JSON.parse(readFileSync(join(tmp, DEFAULT_PATHS.glossary), 'utf8'));
      const cpic = raw.entries.find((e) => e.id === 'cpic');
      assert.equal(cpic.status, 'signed');
      assert.equal(cpic.signedBy.length, 1);
      assert.deepEqual(cpic.reviewedAgainst, ['CPIC Term Standardization 2016']);

      unsignGlossaryEntries(tmp, { ids: ['cpic'] });
      const rawAfter = JSON.parse(readFileSync(join(tmp, DEFAULT_PATHS.glossary), 'utf8'));
      const cpicAfter = rawAfter.entries.find((e) => e.id === 'cpic');
      assert.equal(cpicAfter.status, 'draft');
      assert.deepEqual(cpicAfter.signedBy, []);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('signs and reverts help refusal sentence and articles', () => {
    const tmp = createTempRepo();
    try {
      const res = signHelpItems(tmp, { ids: ['__refusal__', 'what-help-answers'], signers: SIGNERS });
      assert.deepEqual(res.updatedIds, ['__refusal__', 'what-help-answers']);
      assert.equal(verifyWorkspace(tmp).valid, true);

      unsignHelpItems(tmp, { ids: ['__refusal__', 'what-help-answers'] });
      const raw = JSON.parse(readFileSync(join(tmp, DEFAULT_PATHS.help), 'utf8'));
      assert.equal(raw.refusal.status, 'draft');
      assert.deepEqual(raw.refusal.signedBy, []);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('CLI and localhost HTTP signing server', () => {
  it('supports --status, --verify, and --dry-run signing via CLI', async () => {
    const tmp = createTempRepo();
    try {
      const statusRes = await runCli(['--status'], tmp);
      assert.equal(statusRes.exitCode, 0);
      assert.match(statusRes.output, /Frozen vocabulary amendments\s*: 0\/1 signed/);

      const dryRes = await runCli(
        [
          '--sign-amendment',
          '--ids',
          'all',
          '--signer1',
          'Synthetic Pharmacist Alpha|Pharmacist (PharmD)|2026-12-09',
          '--dry-run',
        ],
        tmp,
      );
      assert.equal(dryRes.exitCode, 0);
      assert.match(dryRes.output, /\[dry-run\] Signed/);
      assert.equal(loadMarkdownDoc(tmp, 'vocabulary-amendment').status, 'draft');

      const verifyRes = await runCli(['--verify'], tmp);
      assert.equal(verifyRes.exitCode, 0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('serves the local UI on 127.0.0.1 and enforces pharmacist signing over HTTP', async () => {
    const tmp = createTempRepo();
    const server = createSigningServer(tmp);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    try {
      const page = await fetch(`${base}/`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /Local Pharmacist Signing Workbench/);

      const stateRes = await fetch(`${base}/api/state`);
      assert.equal(stateRes.status, 200);
      const state = await stateRes.json();
      assert.equal(state.summary.amendments.total, 1);

      const badSign = await fetch(`${base}/api/sign/doc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docId: 'vocabulary-amendment', signers: [] }),
      });
      assert.equal(badSign.status, 400);

      const goodSign = await fetch(`${base}/api/sign/doc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docId: 'vocabulary-amendment', signers: [SIGNERS[0]] }),
      });
      assert.equal(goodSign.status, 200);
      assert.equal(loadMarkdownDoc(tmp, 'vocabulary-amendment').status, 'signed');
    } finally {
      server.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
