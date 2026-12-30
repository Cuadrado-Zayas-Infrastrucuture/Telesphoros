// Links target the feature that was added in each revision. The files also work without a hash.
module.exports = [
  ['Patient workspace'],
  ['Guided review'],
  ['Follow-ups'],
  ['Assistant'],
  ['Chat workspace'],
  ['Model selection'],
  ['Resizable chat'],
  ['Chat preferences'],
  ['Patient conversations'],
  ['Pinned conversations'],
  ['Reading hierarchy'],
  ['Compact chat'],
  ['Patient identity'],
  ['Compact demographics'],
  ['Compact workspace'],
  ['Medication review', 'medications'],
  ['Outcome capture', 'visit'],
  ['Longitudinal outcomes', 'outcomes'],
  ['Research cohorts', 'cohorts'],
  ['Cohort analysis', 'analysis'],
  ['Clinician queue'],
  ['Intake and referrals', 'intake'],
  ['PGx report review', 'review'],
  ['Medication alternatives', 'decision'],
  ['Care plan', 'plan'],
  ['Patient check-in', 'invite'],
].map(([title, hash], index) => {
  const id = index + 1;
  return { id, title, url: 'Telesphoros-V' + id + '.html' + (hash ? '#' + hash : '') };
});
