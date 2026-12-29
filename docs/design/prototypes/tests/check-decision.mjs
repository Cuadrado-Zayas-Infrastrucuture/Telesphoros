import assert from 'node:assert/strict';
import { makeRecord } from '../.work/src/review-model.mjs';
import { active, questions, answersFor, updateAnswer, evaluateOption, beginChoice, documentChoice, guides } from '../.work/src/decision-model.mjs';
let passed = 0;
const eq = (value, expected) => {
  assert.deepEqual(value, expected);
  passed++;
};
const data = [
  { acs: 'yes', bleed: 'no', history: 'none', weight: 'adult', risk: 'clear', ticCheck: 'clear', praCheck: 'clear' },
  { intensity: 'moderate', liver: 'no', muscle: 'no', kidney: 'normal', atoCheck: 'clear', pravCheck: 'clear' },
];
function record(med = 0) {
  const r = makeRecord('verified', { id: 'DEMO-X', name: 'Example Patient', dob: '1962-05-08', age: 64, chart: {} });
  r.med = med;
  r.contexts[med] = 'yes';
  for (const [key, val] of Object.entries(data[med])) assert.ok(updateAnswer(r, key, val));
  return r;
}
const today = '2026-12-29';
const save = (r, e = r.choiceDraft) => documentChoice(r, e, today);
function prepare(r, id) {
  assert.ok(beginChoice(r, id));
  Object.assign(r.choiceDraft, { note: 'Sample rationale', confirmed: true });
  return r.choiceDraft;
}
function expect(r, id, status) {
  const opt = evaluateOption(r, id);
  eq(opt.status, status);
  eq(!!opt.dose, status === 'consider');
  eq(beginChoice(r, id), status === 'consider');
}
for (const [m, guide] of guides.entries())
  for (const { id, name } of guide.options) {
    const r = record(m);
    expect(r, id, 'consider');
    eq(updateAnswer(r, 'unexpected', 'clear'), false);
    eq(updateAnswer(r, '__proto__', 'clear'), false);
    eq(updateAnswer(r, questions[m][0].key, 'unexpected'), false);
    for (const q of questions[m])
      for (const v of ['', 'unknown']) {
        const sample = record(m),
          stale = prepare(sample, id);
        eq(updateAnswer(sample, q.key, v), true);
        eq(sample.choiceDraft, undefined);
        eq(save(sample, stale), false);
        expect(sample, id, q.only && id !== q.only ? 'consider' : 'pending');
      }
    for (const change of [
      (r) => r.verified.pop(),
      (r) => (r.capture[m].result = 'unknown'),
      (r) => (r.source[m].gene = 'other'),
      (r) => (r.subject = { ...r.subject, id: 'DEMO-Y' }),
      (r) => (r.patient.age = undefined),
      (r) => (r.patient.age = 17),
      (r) => (r.hold = 'unresolved'),
      (r) => (r.mode = 'reviewer'),
      (r) => (r.contexts[m] = 'no'),
      (r) => (r.linked = false),
      (r) => (r.plans[m] = { action: 'consult' }),
      (r) => (r.med = 2),
    ]) {
      const sample = record(m);
      prepare(sample, id);
      change(sample);
      eq(active(sample), false);
      expect(sample, id, 'held');
      eq(save(sample), false);
    }
    const draft = prepare(r, id);
    eq(save(r, { ...draft }), false);
    r.patient.age = 65;
    eq(save(r), false);
    r.patient.age = 64;
    r.id = 'OTHER-REPORT';
    eq(save(r), false);
    r.id = 'PGX-043';
    draft.confirmed = false;
    eq(save(r), false);
    draft.confirmed = true;
    draft.note = ' ';
    eq(save(r), false);
    draft.note = 'Demo decision';
    eq(beginChoice(r, id), true);
    eq(r.choiceDraft.confirmed, false);
    eq(save(r, draft), false);
    r.choiceDraft.confirmed = true;
    eq(save(r), true);
    eq(r.plans[m].option, name);
    eq(r.plans[m].checks, data[m]);
    eq(r.plans[m].source, r.id);
    eq(updateAnswer(r, questions[m][0].key, 'unknown'), false);
    eq(save(r, draft), false);
    expect(r, id, 'held');
  }
for (const [m, key, v, a, b] of [
  [0, 'acs', 'no', 'held', 'held'],
  [0, 'bleed', 'yes', 'excluded', 'excluded'],
  [0, 'history', 'tia', 'consider', 'excluded'],
  [0, 'history', 'bleed', 'excluded', 'held'],
  [0, 'risk', 'flag', 'held', 'held'],
  [0, 'weight', 'low', 'consider', 'held'],
  [0, 'ticCheck', 'flag', 'held', 'consider'],
  [0, 'praCheck', 'flag', 'consider', 'held'],
  [1, 'liver', 'yes', 'excluded', 'excluded'],
  [1, 'muscle', 'yes', 'held', 'held'],
  [1, 'intensity', 'other', 'held', 'held'],
  [1, 'intensity', 'high', 'consider', 'held'],
  [1, 'atoCheck', 'flag', 'held', 'consider'],
  [1, 'pravCheck', 'flag', 'consider', 'held'],
]) {
  const r = record(m);
  eq(updateAnswer(r, key, v), true);
  guides[m].options.forEach(({ id }, i) => expect(r, id, [a, b][i]));
}
const r = record();
r.patient.age = 75;
expect(r, 'pra', 'held');
expect(r, 'tic', 'consider');
updateAnswer(r, 'bleed', 'yes');
updateAnswer(r, 'risk', 'unknown');
expect(r, 'pra', 'excluded');
const s = record(1);
eq(evaluateOption(s, 'prav').dose, '40 mg once daily');
eq(updateAnswer(s, 'kidney', 'severe'), true);
eq(evaluateOption(s, 'prav').dose, '10 mg once daily');
const prior = prepare(s, 'ato');
answersFor(s).intensity = 'high';
eq(save(s, prior), false);
eq(evaluateOption(s, 'ato').dose, '40 mg once daily');
expect(s, 'tic', 'held');
console.log({ passed, failed: 0 });
