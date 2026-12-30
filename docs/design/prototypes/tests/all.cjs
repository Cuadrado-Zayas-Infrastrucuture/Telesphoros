const { spawnSync } = require('node:child_process');
process.chdir(require('node:path').join(__dirname, '..'));
for (const file of [
  'check-decision.mjs',
  'check-care.mjs',
  'check-patient.mjs',
  'archive.cjs',
  'comparison-test.cjs',
  'decision-test.cjs',
  'care-test.cjs',
  'patient-test.cjs',
  'continuity.cjs',
  'visit-test.cjs',
]) {
  console.log('Running ' + file);
  const task = spawnSync(process.execPath, ['tests/' + file], { stdio: 'inherit' });
  if (task.error) throw task.error;
  if (task.status !== 0) process.exit(task.status ?? 1);
}
