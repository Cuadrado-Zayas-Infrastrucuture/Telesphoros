// Task 11's gene modifier list, for one run (plan SD-D2, SD-D3). The API loads a list only under the production rules, which refuse `synthetic: true`,
// ask for real-form ids and check two signatures. So the launcher writes a COPY of the committed fixture into the run's own directory with one entry,
// `synthetic: false` and two signatures by keys made here, for this run. The founder approved that on 2026-12-22 for this temporary copy only. The
// copy keeps the fixture's source text, "SYNTHETIC TEST FIXTURE - not FDA content", which the API sends with the notice.
const fs = require('node:fs');
const path = require('node:path');
const { generateKeyPairSync, sign } = require('node:crypto');
const { MODIFIER } = require('./data.cjs');

const root = path.resolve(__dirname, '../..');
const FIXTURE = path.join(root, 'data/fixtures/knowledge/synthetic-modifiers/syn-modifiers-a.json');
/** Real in form only: beyond any id HGNC has assigned, as in the backend's own test copy (apps/backend/test/helpers/knowledge.ts). */
const INVENTED_HGNC_ID = 'HGNC:8000201';

/**
 * Writes the signed copy into `directory` and returns the signers' public keys as KNOWLEDGE_SIGNER_KEYS carries them. The private halves exist only
 * inside this call: they are never returned, written or logged.
 */
function writeSignedCopy(directory) {
  const { contentSha256 } = require('../../apps/backend/dist/services/knowledge/content-hash');
  const { signingMessage } = require('../../apps/backend/dist/services/knowledge/signatures');
  const file = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  file.synthetic = false;
  file.entries = [{ ...MODIFIER, hgncId: INVENTED_HGNC_ID, locator: { table: 'Synthetic Table 1' } }];
  const hash = contentSha256(file);
  const signers = ['session-throwaway-a', 'session-throwaway-b'].map(keyId => ({ keyId, ...generateKeyPairSync('ec', { namedCurve: 'prime256v1' }) }));
  file.review = {
    status: 'reviewed',
    reviewedBy: 'SYNTHETIC SESSION - not a person',
    reviewedAt: new Date().toISOString().slice(0, 10),
    contentSha256: hash,
    signatures: signers.map(({ keyId, privateKey }) => ({
      keyId,
      algorithm: 'ecdsa-p256-sha256',
      signature: sign('sha256', signingMessage(file.id, hash), { key: privateKey, dsaEncoding: 'der' }).toString('base64'),
    })),
  };
  fs.mkdirSync(directory, { mode: 0o700 });
  fs.writeFileSync(path.join(directory, path.basename(FIXTURE)), `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
  return JSON.stringify(Object.fromEntries(signers.map(({ keyId, publicKey }) => [keyId, publicKey.export({ type: 'spki', format: 'pem' }).toString()])));
}

module.exports = { writeSignedCopy, FIXTURE };
