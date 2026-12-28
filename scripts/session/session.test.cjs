// Starts the real session stack once, checks what a machine can of the protocol's tasks 10, 11 and 12 as the participant, then stops it and checks that
// nothing is left. Run by CI's browser-demo job (`pnpm test:session`); it needs the backend built, PostgreSQL 16 and the pinned Moto, as README.md says.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawn, spawnSync } = require('node:child_process');
const { PEOPLE, MODIFIER, CHECKED_DRUG, PATIENTS } = require('./data.cjs');
const { FIXTURE } = require('./gene-modifiers.cjs');
const { signIn, call } = require('./seed.cjs');

const START = path.join(__dirname, 'start.cjs');
const READY = /^Session ready: (http:\/\/127\.0\.0\.1:\d+) \(.*; files in (\/.+)\)$/gm;
const portOf = (name, fallback) => process.env[name] || fallback;
const api = `http://127.0.0.1:${portOf('SESSION_API_PORT', '3010')}`;
const idp = `http://127.0.0.1:${portOf('SESSION_IDP_PORT', '4010')}`;
const pgPort = portOf('SESSION_PG_PORT', '54483');
const servicePorts = [['WEB', '4173'], ['IDP', '4010'], ['API', '3010'], ['ISSUER', '3013'], ['MOTO', '5558'], ['PG', '54483']].map(([name, fallback]) => portOf(`SESSION_${name}_PORT`, fallback));

/** Starts the launcher and waits for its one ready line. */
async function startSession() {
  const child = spawn(process.execPath, [START], { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; process.stdout.write(chunk); });
  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve(code ?? signal)));
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The session was not ready within three minutes.')), 180_000);
    child.stdout.on('data', () => {
      const [line] = output.matchAll(READY);
      if (line) { clearTimeout(timer); resolve({ app: line[1], run: line[2] }); }
    });
    exited.then(code => { clearTimeout(timer); reject(new Error(`The session ended before it was ready (${code}).`)); });
  });
  /** Ctrl+C. Returns the launcher's exit code; one that does not end within a minute is killed, which fails the check of that code. */
  const stop = async () => {
    child.kill('SIGINT');
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    const code = await exited;
    clearTimeout(timer);
    return code;
  };
  try {
    return { ...(await ready), stop, readyLines: () => [...output.matchAll(READY)].length };
  } catch (error) {
    await stop();
    throw error;
  }
}

const listening = port => new Promise(resolve => {
  const socket = net.connect(Number(port), '127.0.0.1', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

/** Written by every request, reads included: the issuer's capabilities and the access record. They say who asked, not what was stored about a patient. */
const ACCESS_RECORDS = ['capability_issuance_log', 'security_audit_events', 'tenant_capabilities'];
/** Every other table's row count, read as the database's owner: what "stored nothing" is measured against. */
async function rowCounts() {
  const { Client } = createRequire(path.join(__dirname, '../../apps/backend/package.json'))('pg');
  const client = new Client({ connectionString: `postgresql://session_owner@127.0.0.1:${pgPort}/synthetic_session` });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public' AND NOT tablename = ANY($1) ORDER BY 1", [ACCESS_RECORDS]);
    const counts = {};
    for (const { name } of rows) counts[name] = Number((await client.query(`SELECT count(*) AS n FROM ${name}`)).rows[0].n);
    return counts;
  } finally {
    await client.end();
  }
}

test('the launcher refuses real signing settings and production, before it starts anything', () => {
  for (const [setting, value] of [['KNOWLEDGE_SIGNER_KEYS', '{}'], ['KNOWLEDGE_SIGNER_KEYS', ''], ['SIGNED_KNOWLEDGE_DIR', '/nowhere'], ['NODE_ENV', 'production']]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [START], { env: { ...process.env, [setting]: value }, encoding: 'utf8', timeout: 20_000 });
    assert.equal(status, 1, `${setting} must stop the launcher`);
    assert.match(stderr, new RegExp(`^The session did not start: ${setting} is `));
    assert.equal(stdout, '');
  }
});

test('a session has the protocol\'s data, and leaves nothing behind', async t => {
  const fixtureBefore = fs.readFileSync(FIXTURE);
  const session = await startSession();
  let stopCode;
  try {
    const participant = await signIn({ idp, app: session.app }, PEOPLE.participant);
    const get = route => call(api, participant, 'GET', route, { expect: 200 });
    const patients = new Map();
    for (let page = 1, pages = 1; page <= pages; page += 1) {
      const answer = await get(`/patients?page=${page}&pageSize=20`);
      pages = answer.meta.totalPages;
      for (const patient of answer.data) patients.set(patient.label, patient.id);
    }
    const labelOf = id => [...patients].find(([, value]) => value === id)?.[0];
    const evaluationsOf = async label => (await get(`/evaluations?patientId=${patients.get(label)}&page=1&pageSize=100`)).data;

    await t.test('one ready line, and the screens are served', async () => {
      assert.equal(session.readyLines(), 1);
      assert.match(await (await fetch(session.app)).text(), /<div id="root">/);
    });

    await t.test('tasks 1 and 9: every patient is there, on more than one page, and one has 20 results', async () => {
      assert.deepEqual([...patients.keys()].sort(), PATIENTS.map(({ label }) => label).sort());
      assert.ok(patients.size > 20, 'the patient list shows 20 to a page');
      const results = (await evaluationsOf('SYN-520')).filter(evaluation => evaluation.current).flatMap(evaluation => evaluation.results);
      assert.ok(results.filter(result => result.outcome === 'shown').length >= 20);
    });

    await t.test('tasks 3 to 5: SYN-204 has a recommendation, a drug held for a missing gene, and a medication with no guideline', async () => {
      const [evaluation, ...others] = await evaluationsOf('SYN-204');
      assert.equal(others.length, 0);
      assert.equal(evaluation.current, true);
      assert.deepEqual(evaluation.results.map(({ drug, outcome, reasonCode }) => [drug, outcome, reasonCode]).sort(), [['drugq', 'shown', null], ['drugz', 'held', 'gene-absent']]);
      const profile = await get(`/patients/${patients.get('SYN-204')}/genomic-profile`);
      assert.deepEqual(profile.medications.map(({ name, word }) => [name, word]), [['acetaminophen', 'no-guideline-loaded']]);
    });

    await t.test('task 10: the home lists the overdue follow-up, the one due today and both reports with a held result', async () => {
      for (const [status, label] of [['overdue', 'SYN-611'], ['today', 'SYN-612']]) {
        const { items } = await get(`/followups?assignment=mine&status=${status}`);
        assert.deepEqual(items.map(item => [item.patientLabel, item.dueState]), [[label, status]]);
      }
      // Home's own request. SYN-204's report was evaluated with one drug held; SYN-613's is held as a whole.
      const held = await get('/evaluations?current=true&held=true&page=1&pageSize=5');
      const heldDrugs = evaluation => evaluation.results.filter(({ outcome }) => outcome === 'held').map(({ drug }) => drug);
      assert.deepEqual(held.data.map(evaluation => [labelOf(evaluation.patientId), evaluation.holdCode, heldDrugs(evaluation)]).sort(), [['SYN-204', null, ['drugz']], ['SYN-613', 'findings-not-reviewed', []]]);
      assert.equal(held.meta.total, 2);
    });

    await t.test('task 11: the GENEA card of SYN-307 carries the notice, with the fixture\'s own source text', async () => {
      const profile = await get(`/patients/${patients.get('SYN-307')}/genomic-profile`);
      assert.deepEqual(profile.modifierLists, { loaded: true });
      const notices = Object.fromEntries(profile.genes.map(({ gene, contextNotices }) => [gene, contextNotices]));
      assert.deepEqual(Object.keys(notices).sort(), ['GENEA', 'GENEB']);
      assert.deepEqual(notices.GENEB, []);
      assert.equal(notices.GENEA.length, 1);
      const [notice] = notices.GENEA;
      assert.deepEqual([notice.medication.rxcui, notice.medication.name, notice.effect], [MODIFIER.rxcui, MODIFIER.ingredient, MODIFIER.effect]);
      assert.equal(notice.source.source, 'SYNTHETIC TEST FIXTURE - not FDA content');
    });

    await t.test('task 12: checking the drug says no guideline is loaded, and stores nothing', async () => {
      const before = await rowCounts();
      assert.ok(before.evaluations > 0 && before.patient_medications > 0, 'the counts can see the seeded rows');
      const { check, medications } = await get(`/patients/${patients.get('SYN-307')}/genomic-profile?rxcui=${CHECKED_DRUG.rxcui}`);
      assert.equal(check.rxcui, CHECKED_DRUG.rxcui);
      assert.equal(check.word, 'no-guideline-loaded');
      assert.deepEqual(check.results, []);
      assert.ok(!medications.some(({ rxcui }) => rxcui === CHECKED_DRUG.rxcui), 'SYN-307 does not take the drug');
      assert.deepEqual(await rowCounts(), before);
    });

    await t.test('the run directory holds public keys\' signatures only, never a private key', () => {
      const [list] = fs.readdirSync(path.join(session.run, 'gene-modifiers'));
      assert.equal(list, path.basename(FIXTURE));
      const found = spawnSync('grep', ['-rl', 'PRIVATE KEY', session.run], { encoding: 'utf8' });
      assert.equal(found.stdout, '');
      assert.equal(found.status, 1, 'grep read the directory and found none');
    });
  } finally {
    stopCode = await session.stop();
  }

  await t.test('stopping removes the run directory and the database with it, and frees every port', async () => {
    assert.equal(stopCode, 0);
    assert.equal(fs.existsSync(session.run), false);
    for (const port of servicePorts) assert.equal(await listening(port), false, `port ${port} is free`);
  });

  await t.test('the committed fixture is unchanged: synthetic and unsigned', () => {
    assert.ok(fs.readFileSync(FIXTURE).equals(fixtureBefore));
    const fixture = JSON.parse(fixtureBefore);
    assert.equal(fixture.synthetic, true);
    assert.deepEqual(fixture.review, { status: 'unreviewed' });
  });
});
