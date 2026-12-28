// The usability protocol's data list (docs/design/clinical-workspace-usability-protocol.md, "Before the session"). The seed creates exactly this
// and the CI test reads it, so the protocol, the seed and the test cannot drift. Everything is synthetic: every gene, every guideline and every
// drug-gene pairing is invented. Drug names are real, because a medication can only be recorded from the bundled RxNorm list.

/** The fake identity provider's users (packages/fake-idp), all in the same synthetic clinic. The uploader and the reviewer must be two people. */
const PEOPLE = { participant: 'alice', uploader: 'hal', reviewer: 'gina' };

/** RxNorm ids of the bundled drug list. */
const DRUGS = { acetaminophen: '161', hydralazine: '5470', lisinopril: '29046' };

/** Task 11 (SD-D2): the one entry of the session's modifier list. GENEA is invented, so nothing here is said of a real gene. */
const MODIFIER = { ingredient: 'hydralazine', rxcui: DRUGS.hydralazine, gene: 'GENEA', effect: 'inhibitor', strength: 'strong' };

/** Task 12: a drug SYN-307 does not take. */
const CHECKED_DRUG = { name: 'lisinopril', rxcui: DRUGS.lisinopril };

// One report. `genes` are the reported calls. GENEA alone gives a recommendation for drugq and holds drugz for the missing GENEB; with both genes, both
// drugs have one. A report whose findings nobody has reviewed is held as a whole. Home lists it, and SYN-204, where one drug is held.
const GENEA_ONLY = { genes: { GENEA: '*1/*1' }, reviewed: true };
const BOTH_GENES = { genes: { GENEA: '*1/*1', GENEB: '*3/*3' }, reviewed: true };
const NOT_REVIEWED = { genes: { GENEA: '*1/*1' }, reviewed: false };

/** `followUp.dueInDays` counts from the day the stack starts, in this machine's timezone. */
const PATIENTS = [
  // Tasks 1, 3 to 8. A current recommendation, a drug held for a missing gene, and a recorded medication with no guideline.
  { label: 'SYN-204', reports: [GENEA_ONLY], medications: [DRUGS.acetaminophen] },
  // Task 1: one character away from SYN-204, and without a report, so the participant's upload is the first.
  { label: 'SYN-2041', reports: [], medications: [] },
  // Tasks 11 and 12.
  { label: 'SYN-307', reports: [BOTH_GENES], medications: [DRUGS.hydralazine] },
  // Task 9: two drugs in each of 10 reports, so 20 results.
  { label: 'SYN-520', reports: Array.from({ length: 10 }, () => BOTH_GENES), medications: [] },
  // Task 10.
  { label: 'SYN-611', reports: [], medications: [DRUGS.acetaminophen], followUp: { dueInDays: -3, note: 'Synthetic reminder: ask how the medicine is going.' } },
  { label: 'SYN-612', reports: [], medications: [DRUGS.acetaminophen], followUp: { dueInDays: 0, note: 'Synthetic reminder: ask how the medicine is going.' } },
  { label: 'SYN-613', reports: [NOT_REVIEWED], medications: [] },
  // Tasks 1 and 9: the patient list shows 20 to a page.
  ...Array.from({ length: 18 }, (_, i) => ({ label: `SYN-${701 + i}`, reports: [], medications: [] })),
];

/** What the API's routes cannot create in this build, so the seed does not, and the protocol says to skip it. */
const NOT_SEEDED = ['A withdrawn result (task 6): only the lab-report pipeline can withdraw one, and the API refuses that pipeline beside the synthetic assessment.'];

module.exports = { PEOPLE, DRUGS, MODIFIER, CHECKED_DRUG, PATIENTS, NOT_SEEDED };
