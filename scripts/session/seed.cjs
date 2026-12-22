// Creates the protocol's data (data.cjs) through the API's own routes, as signed-in synthetic people would: never by writing to tables.
// The one thing it cannot do is named in data.cjs (NOT_SEEDED).
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { PEOPLE, PATIENTS } = require('./data.cjs');

const root = path.resolve(__dirname, '../..');
const PACKAGE = path.join(root, 'data/fixtures/pgx-contracts/resolved/package.json');
const CLIENT_ID = 'e2e-client';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** Signs in through the fake identity provider's own pages (authorization code with PKCE), as a browser does. Returns the access token. */
async function signIn({ idp, app }, name) {
  const { DEFAULT_USERS } = require('../../packages/fake-idp/dist/index.js');
  const user = DEFAULT_USERS.find(candidate => candidate.email === `${name}@example.test`);
  if (!user) throw new Error(`No synthetic user is called ${name}.`);
  const verifier = randomBytes(32).toString('base64url');
  const redirectUri = `${app}/auth/callback`;
  const request = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email', state: randomUUID(),
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  const login = await fetch(`${idp}/oauth2/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams([...request, ['user', user.sub]]) });
  const back = await fetch(new URL(login.headers.get('location'), idp), { redirect: 'manual', headers: { cookie: login.headers.get('set-cookie').split(';')[0] } });
  const code = new URL(back.headers.get('location')).searchParams.get('code');
  const answer = await fetch(`${idp}/oauth2/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: CLIENT_ID, code, redirect_uri: redirectUri, code_verifier: verifier }),
  });
  if (!answer.ok) throw new Error(`Sign-in as ${name} failed (${answer.status}).`);
  return { sub: user.sub, token: (await answer.json()).access_token };
}

/** One API call. A refusal names the method, the path and the statuses, never the body or the token. */
async function call(api, person, method, route, { expect, json, bytes, headers = {} } = {}) {
  const response = await fetch(`${api}/api/v1${route}`, {
    method,
    headers: { Authorization: `Bearer ${person.token}`, ...(json || bytes ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: json ? JSON.stringify(json) : bytes,
  });
  if (response.status !== expect) {
    await response.body?.cancel();
    throw new Error(`${method} ${route}: got ${response.status}, expected ${expect}`);
  }
  return response.json();
}

/** The synthetic laboratory package with these genes and an identity of its own. Its embedded assessment is left out, as the contract allows. */
function packageFor(label, genes) {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE, 'utf8'));
  pkg.assessment = null;
  const { report } = pkg;
  const laboratoryId = `syn-lab-${randomUUID()}`;
  report.patientId = label.toLowerCase();
  report.laboratoryId = laboratoryId;
  report.assay.manifest.laboratoryId = laboratoryId;
  const [finding] = report.findings;
  const [target] = report.assay.manifest.targets;
  const names = Object.keys(genes);
  const id = gene => gene.replace('GENE', '').toLowerCase();
  report.assay.manifest.targets = names.map(gene => ({ ...target, id: `syn-target-${id(gene)}`, gene, alleles: ['*1', '*3'], limitations: ['Invented target.'] }));
  report.findings = names.map(gene => ({
    ...finding, id: `syn-finding-${id(gene)}`, targetId: `syn-target-${id(gene)}`, gene,
    reportedCall: { kind: 'diplotype', originalText: genes[gene], value: genes[gene], phase: 'resolved', copyNumber: 2 },
  }));
  return Buffer.from(JSON.stringify(pkg));
}

/** Upload, patient link by a second person, storage, review of each finding by the second person, assessment. Returns the stored evaluation. */
async function addReport(api, { uploader, reviewer }, patient, { genes, reviewed }) {
  const bytes = packageFor(patient.label, genes);
  const report = await call(api, uploader, 'POST', '/reports', { expect: 201, json: { patientId: patient.id, type: 'structured', filename: 'package.json', sizeBytes: bytes.length } });
  const at = `/reports/${report.id}`;
  const { revision } = await call(api, uploader, 'GET', `${at}/upload-state`, { expect: 200 });
  const attempt = await call(api, uploader, 'POST', `${at}/upload-attempts`, { expect: 201, json: { requestId: randomUUID(), revision, contentType: 'application/json', sha256: sha256(bytes) } });
  await call(api, uploader, 'PUT', `${at}/upload-attempts/${attempt.attemptId}/bytes`, { expect: 200, bytes, headers: { 'X-Upload-Revision': String(attempt.revision) } });
  const preview = await call(api, uploader, 'GET', `${at}/structured-preview`, { expect: 200 });
  const source = { patientId: preview.patientId, sha256: preview.source.sha256, objectVersion: preview.source.objectVersion };
  const sourcePatientReference = preview.laboratoryReport.patientId;
  const link = await call(api, reviewer, 'POST', `${at}/structured-preview/patient-link`, { expect: 201, json: { ...source, sourcePatientReference, decision: 'verified', basisCode: 'documented-clinic-procedure' } });
  const binding = { ...source, patientLinkDecisionId: link.id };
  const saved = await call(api, uploader, 'POST', `${at}/structured-preview/record`, { expect: 201, json: { ...binding, sourcePatientReference } });
  if (reviewed) {
    for (const finding of preview.laboratoryReport.findings) {
      await call(api, reviewer, 'POST', `${at}/structured-preview/review`, {
        expect: 201,
        json: { ...binding, requestId: randomUUID(), revisionId: saved.record.id, findingId: finding.id, decision: 'accepted-as-evidence', reasonCode: 'matches-source' },
      });
    }
  }
  return call(api, uploader, 'POST', `${at}/structured-assessment`, { expect: 201 });
}

/** Today plus `days` as this machine's calendar shows it: the follow-up's own timezone decides what is overdue. */
function calendarDate(days, timezone) {
  const now = new Date();
  now.setDate(now.getDate() + days);
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

async function seedSession({ api, idp, app }) {
  const people = {};
  for (const [role, name] of Object.entries(PEOPLE)) people[role] = await signIn({ idp, app }, name);
  const { uploader, participant } = people;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const wanted of PATIENTS) {
    const patient = await call(api, uploader, 'POST', '/patients', { expect: 201, json: { label: wanted.label } });
    const at = `/patients/${patient.id}`;
    for (const report of wanted.reports) await addReport(api, people, patient, report);
    let medication;
    for (const rxcui of wanted.medications) {
      const { list } = await call(api, uploader, 'GET', `${at}/medications/drugs`, { expect: 200 });
      medication = await call(api, uploader, 'POST', `${at}/medications`, {
        expect: 201,
        json: { requestId: randomUUID(), rxcui, listVersion: list.version, status: 'active', source: 'clinician-entered', startMonth: '2026-01', stopMonth: null },
      });
    }
    if (wanted.followUp) {
      const { dueInDays, note } = wanted.followUp;
      await call(api, uploader, 'POST', `${at}/followups`, {
        expect: 201,
        json: {
          requestId: randomUUID(), action: 'schedule', medicationId: medication.id, decisionId: null, assessment: null, note,
          next: { date: calendarDate(dueInDays, timezone), timezone, assignee: participant.sub },
        },
      });
    }
  }
}

module.exports = { seedSession, signIn, call };
