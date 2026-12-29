import assert from 'node:assert/strict';
import { makeRecord } from '../.work/src/review-model.mjs';
import { updateAnswer, beginChoice } from '../.work/src/decision-model.mjs';
import { readyCare, newCare, displayDate, openSample, finalize, addDays, dateOK } from '../.work/src/care-model.mjs';
const today = '2026-12-28';
let passes = 0;
function eq(x, y) {
  assert.deepEqual(x, y);
  passes++;
}
const sample = (key = 'verified') => makeRecord(key, { id: 'DEMO-TEST', name: 'Example Patient', age: 64, dob: '1962-05-08', chart: {} });
function ready() {
  const r = sample();
  openSample(r, 'en');
  r.choiceDraft.care = newCare(r, today);
  r.choiceDraft.confirmed = true;
  return r;
}
for (const key of ['pending', 'conflict']) {
  const r = sample(key);
  openSample(r, 'es');
  eq(r.choiceDraft, undefined);
  eq(r.contexts, {});
}
eq(addDays(today, 7), '2027-01-04');
eq(displayDate('2027-01-11', 'es'), '11 de enero de 2027');
eq(displayDate('2027-01-11'), 'January 11, 2027');
eq(dateOK(today, today), true);
eq(dateOK('2028-02-29', today), true);
for (const changes of [
  { lang: 'fr' },
  { lang: 1 },
  { note: '' },
  { note: '    ' },
  { note: 'A'.repeat(651) },
  { targets: [1, 1] },
  { targets: [] },
  { targets: ['0'] },
  { targets: [4] },
  { targets: [-1] },
  { targets: null },
  ...['', '2026-12-27', '2027-02-29', '2027-01-01T00:00:00Z', '2027-13-10', 'invalid', null].map((date) => ({ date })),
]) {
  const r = ready(),
    d = r.choiceDraft;
  Object.assign(d.care, changes);
  eq(readyCare(d.care, d.id, today), false);
  eq(
    finalize(r, d, today, () => assert.fail('invalid draft scheduled')),
    false,
  );
  eq(r.plans, {});
}
for (const action of [
  (r, d) => (d.confirmed = false),
  (r, d) => (d.note = '  '),
  (r, d) => (d.note = 'X'.repeat(501)),
  (r) => (r.mode = 'reviewer'),
  (r) => (r.contexts[0] = 'no'),
  (r) => (r.hold = 'conflict'),
  (r) => (r.source[0].result = 'unsupported'),
  (r) => (r.subject = { ...r.patient, id: 'DEMO-OTHER' }),
  (r) => (r.patient.age = 70),
  (r) => (r.med = 1),
  (r) => updateAnswer(r, 'bleed', 'yes'),
  (r) => updateAnswer(r, 'ticCheck', 'unknown'),
]) {
  const r = ready(),
    d = r.choiceDraft;
  action(r, d);
  eq(
    finalize(r, d, today, () => assert.fail('stale draft scheduled')),
    false,
  );
  eq(r.plans, {});
}
for (const id of ['tic', 'pra', 'ato', 'prav']) {
  const r = sample();
  r.med = ['tic', 'pra'].includes(id) ? 0 : 1;
  r.contexts[r.med] = 'yes';
  for (const [q, v] of Object.entries(
    r.med
      ? { intensity: 'moderate', kidney: 'normal', muscle: 'no', liver: 'no', atoCheck: 'clear', pravCheck: 'clear' }
      : { acs: 'yes', bleed: 'no', history: 'none', risk: 'clear', weight: 'adult', praCheck: 'clear', ticCheck: 'clear' },
  ))
    eq(updateAnswer(r, q, v), true);
  eq(beginChoice(r, id), true);
  const d = r.choiceDraft,
    attached = [];
  d.care = newCare(r, today);
  d.note = 'Example rationale';
  d.confirmed = true;
  eq(d.care.date, addDays(today, r.med ? 28 : 7));
  eq(
    finalize(r, d, today, () => false),
    false,
  );
  eq(r.plans, {});
  eq(r.choiceDraft, d);
  d.care.targets = [0, 2];
  d.care.lang = 'es';
  function attach(patient, task) {
    eq(patient, r.patient);
    attached.push(task);
    return true;
  }
  eq(finalize(r, d, today, attach), true);
  eq(finalize(r, d, today, attach), false);
  eq(attached.length, 1);
  const plan = r.plans[r.med];
  eq(plan.reminder, attached[0]);
  eq(plan.reminder.due, d.care.date);
  eq(plan.reminder.care.drug, plan.option);
  eq(plan.reminder.care.gene, r.source[r.med].gene);
  eq(plan.reminder.goal, r.med ? 'Muscle symptoms / Medication use' : 'Bleeding / Medication use');
  eq(plan.reminder.care.rationale, d.note);
  eq(plan.care.lang, 'es');
  d.care.targets.length = 0;
  eq(plan.care.targets, [0, 2]);
}
console.log({ passes, fail: 0 });
