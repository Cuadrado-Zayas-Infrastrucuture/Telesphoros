import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tx, questions, optionsFor, valid, update, pathFor, submission } from '../.work/src/patient-model.mjs';
let passes = 0;
function eq(a, b) {
  assert.deepEqual(a, b);
  passes++;
}
const ctx = { drug: 'Simvastatin', baseline: 4, metrics: [['ldl', 'LDL', 'mg/dL']], today: '2026-12-28' };
const plain = { drug: 'Ticagrelor', metrics: [], today: ctx.today };
const full = {
  safety: 'no',
  response: 'worsened',
  symptoms: 'yes',
  symptom: ['Muscle pain', 'Other'],
  other: 'Example',
  onset: 'week',
  severity: 'Severe',
  impact: 'some',
  score: '0',
  adherence: 'missed',
  barriers: ['Cost', 'Access'],
  missed: '2',
  measurement: 'yes',
  values: ['86,3'],
  date: '2026-12-21',
};
const brief = { safety: 'no', response: 'unchanged', symptoms: 'no', adherence: 'all' };
eq(pathFor(plain, brief), ['safety', 'response', 'symptoms', 'adherence']);
eq(optionsFor(ctx, 'symptom')[0].key, 'Muscle pain');
eq(optionsFor(plain, 'symptom')[0].key, 'Bruising');
const submit = (a, lang = 'es') => submission(ctx, a, lang);
const ok = submit(full);
eq(ok.language, 'es');
eq(ok.details.measurements, [{ code: 'ldl', unit: 'mg/dL', value: 86.3, observedOn: full.date, source: 'patient-reported' }]);
eq(ok.details.score, '0');
eq(ok.answers, { response: 'worsened', symptoms: 'reported', adherence: 'taking-reported' });
eq(Object.isFrozen(ok.details.symptom), true);
eq(Object.isFrozen(ok.responses[0]), true);
eq(submit(full, 'xx'), null);
for (const k of pathFor(ctx, full)) {
  const absent = { ...full };
  delete absent[k];
  eq(submit(absent), null);
  eq(submit({ ...full, [k]: 'unknown-key' }), null);
}
for (const [k, q] of Object.entries(questions)) {
  for (const text of [q.title, q.label, ...q.choices.map((o) => o.text)]) {
    eq(typeof tx(text, 'es'), 'string');
    eq(typeof tx(text, 'en'), 'string');
    eq(
      text.every((t) => t.trim().length > 0),
      true,
    );
  }
  eq(new Set(q.choices.map((o) => o.key)).size, q.choices.length);
}
for (const safety of ['unknown', 'yes', 'bogus']) {
  eq(submit({ ...full, safety }), null);
  eq(update(ctx, full, 'safety', safety), { safety });
}
for (const values of [[], [''], ['1.2.3'], [' '], ['1e2'], ['-1'], ['5.'], ['0,0001'], ['3', '4'], ['Infinity'], [42]]) {
  eq(submit({ ...full, values }), null);
}
for (const date of ['2026-12-29', '2025-02-29', '2026-13-01', 'not a date', '', '1234-01-01']) eq(submit({ ...full, date }), null);
for (const symptom of [[], ['Other', 'Other'], ['Unvalidated']]) eq(submit({ ...full, symptom }), null);
for (const other of ['', ' ', 'a'.repeat(101)]) eq(submit({ ...full, other }), null);
for (const adherence of ['stopped', 'never', 'missed', 'unknown', 'all']) {
  const data = submit({ ...full, adherence });
  eq(data.answers.adherence, adherence === 'unknown' ? 'not-assessed' : ['missed', 'all'].includes(adherence) ? 'taking-reported' : 'not-taking-reported');
  eq('missed' in data.details, adherence === 'missed');
  eq('barriers' in data.details, !['all', 'unknown'].includes(adherence));
}
let edit = update(ctx, full, 'measurement', 'no');
eq(edit.date, undefined);
eq(edit.values, undefined);
edit = update(ctx, edit, 'adherence', 'all');
eq(edit.missed, undefined);
eq(edit.barriers, undefined);
edit = update(ctx, edit, 'symptoms', 'no');
for (const k of ['symptom', 'onset', 'severity', 'impact', 'other', 'score']) eq(edit[k], undefined);
eq(submit(edit), null);
eq(submit({ ...edit, score: 'unknown' }).details.score, 'unknown');
eq(submission(plain, edit, 'es').details.measurements, undefined);
eq(submission(plain, brief, 'en').answers.symptoms, 'none-reported');
const bp = {
  ...ctx,
  metrics: [
    ['systolic', 'Top', 'mmHg'],
    ['diastolic', 'Bottom', 'mmHg'],
  ],
};
eq(valid(bp, full, 'measurement'), false);
eq(
  submission(bp, { ...full, values: ['121', '79'] }, 'es').details.measurements.map((m) => m.value),
  [121, 79],
);
eq(valid({ ...ctx, metrics: [['a1c', 'A1c', '%']] }, { ...full, values: ['101'] }, 'measurement'), false);
eq(ok.details.other, 'Example');
const dependencies = Object.keys(JSON.parse(fs.readFileSync('.work/checks/standalone-bundle.json')).inputs)
  .filter((k) => k.startsWith('src/'))
  .sort();
eq(dependencies, ['src/checkin.tsx', 'src/patient-model.mjs', 'src/standalone.tsx']);
const source = fs.readFileSync('dist/Patient-V26.html', 'utf8');
eq(/DEMO-0042|Elena Rivera|PGX-043|id="profile"|id="admin"/.test(source), false);
console.log({ passes, fail: 0 });
