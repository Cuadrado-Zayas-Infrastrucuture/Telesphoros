import { defineWords } from './defineWords';

/*
 * The patient page's top-level fixed words (spec 050 LS3a): the page frame, banner, demographics section, medications section, and clinical
 * results/follow-up outcome wrapper. English only until the founders' Spanish (LS3b), which goes into each table's `es`. Patient identity values
 * (names, dates of birth), drug names, gene symbols and synthetic labels are data and never live here (R9, R12); placeholders carry only the
 * runtime value.
 *
 * Clinical and patient-safety tables (`DEMOGRAPHICS_WORDS`, `MEDICATIONS_WORDS`, `RESULTS_WORDS`, `TIMELINE_WORDS`, `HANDOVER_WORDS`, alongside `IDENTITY_TABLE` in
 * `lib/patientIdentity.ts`) require two named, dated pharmacist signers before Spanish can ship (R7). Interface tables (`PATIENT_PAGE_WORDS`,
 * `PATIENT_BANNER_WORDS`) are checked by one founder (LS-D4).
 */

export const PATIENT_PAGE_WORDS = defineWords({
  id: 'patient-page',
  en: {
    title: 'Patient',
    titleWithLabel: (label: string) => `Patient ${label}`,
    loadFailed: 'The patient could not be loaded. Please retry.',
    heading: 'Patient',
    retry: 'Retry',
    backToPatients: 'Back to patients',
    backToHome: 'Back to home',
    loading: 'Loading patient record…',
    patientsBreadcrumb: 'Patients',
    syntheticAdded: (addedAt: string) => `Synthetic patient added ${addedAt}`,
    syntheticBannerLead: 'Synthetic data only.',
    syntheticBannerRest: 'Clinical use not approved.',
    tabsLabel: 'Patient record',
    tabMedications: 'Medications',
    tabGenes: 'Genes',
    tabLab: 'Lab',
    tabHistory: 'History',
    shortcuts: 'Patient shortcuts',
    checkMedicine: 'Check medicine',
    timeline: 'Timeline',
    followups: 'Follow-ups',
    results: 'Results',
    demographics: 'Demographics',
    exportMenu: 'Export',
    manageMedications: 'Manage medications',
    followupsOverdue: (count: number) => (count === 1 ? '1 follow-up is overdue.' : `${count} follow-ups are overdue.`),
    followupsUnread: 'The follow-ups could not be read.',
    openFollowups: 'Open follow-ups',
  },
});

export const PATIENT_BANNER_WORDS = defineWords({
  id: 'patient-banner',
  en: {
    groupLabel: 'Patient identity',
    dateOfBirth: 'Date of birth',
    age: 'Age',
    sex: 'Sex',
    years: (age: string) => `${age} years`,
    sexMale: 'Male',
    sexFemale: 'Female',
  },
});

export const DEMOGRAPHICS_WORDS = defineWords({
  id: 'patient-demographics',
  clinical: true,
  en: {
    heading: 'Demographics',
    erased: "This patient's identity was erased. Its versions can no longer be read, and none can be added.",
    earlierVersion: (version: string) => `Showing version ${version}, an earlier version.`,
    showCurrent: 'Show the current version',
    empty: 'No demographics recorded yet.',
    correct: 'Correct',
    record: 'Record demographics',
  },
});

export const MEDICATIONS_WORDS = defineWords({
  id: 'patient-medications',
  clinical: true,
  namePairs: [
    ['details', 'detailsFor'],
    ['correct', 'correctFor'],
    ['stop', 'stopFor'],
    ['earlierVersions', 'earlierVersionsFor'],
  ],
  en: {
    heading: 'Medications',
    mergedHeading: 'Medications from merged charts',
    mergedFailed: 'Could not verify medications from merged charts.',
    mergedHint: 'Read only. The medication check below excludes these entries. Open the original chart to review or change a medication.',
    mergedOwner: (label: string) => `Open ${label}`,
    mergedAll: (count: string) => `Show all ${count} medications`,
    mergedLess: 'Show fewer medications',
    refresh: 'Refresh medications',
    disclaimer: 'Recorded medications only. This list does not change reports or provide drug–gene guidance.',
    counts: (active: string, stopped: string) => `${active} active · ${stopped} stopped`,
    filterLabel: 'Find recorded medication',
    saved: 'Medication saved.',
    loadFailed: 'Medications could not be loaded.',
    reload: 'Reload medications',
    loading: 'Loading medications…',
    empty: 'No medications recorded yet.',
    noFilterMatch: 'No recorded medications match this filter.',
    listLabel: 'Recorded medications',
    details: 'Details',
    detailsFor: (name: string) => `Details for ${name}`,
    currentVersion: (version: string) => `Version ${version} (current)`,
    correct: 'Correct',
    correctFor: (name: string) => `Correct ${name}`,
    stop: 'Stop',
    stopFor: (name: string) => `Stop ${name}`,
    earlierVersions: 'Earlier versions',
    earlierVersionsFor: (name: string) => `Earlier versions of ${name}`,
    add: 'Add medication',
    drugListUnavailable: 'The verified drug list is unavailable. Medication changes are disabled.',
  },
});

export const RESULTS_WORDS = defineWords({
  id: 'patient-results',
  clinical: true,
  en: {
    sectionLabel: 'Recorded results',
    heading: 'Results and decisions',
    followupWaiting: 'Decision saved. Its follow-up step opens when the follow-up form that is open now is closed. Until then no reminder exists for it.',
    decisionFollowupSaved: 'Decision saved. Follow-up saved.',
    decisionNoFollowup: 'Decision saved. No follow-up was scheduled, so no reminder was created.',
    followupNotLinkable:
      'This result belongs to another record merged with this one. A follow-up cannot be linked to its decision here. Use “Schedule follow-up” below to schedule one without the link.',
  },
});

/**
 * The patient timeline (workflow item #11): one chronological list of what happened to this patient, each row quoting the record it came
 * from. A row's date is the record's own date, formatted where the row is built; a follow-up row shows its assessment date, and the date
 * it was recorded. Data vocabularies stay in their own label maps (`decisionLabels`, `CDR_CODE_LABELS`), never here.
 */
export const TIMELINE_WORDS = defineWords({
  id: 'patient-timeline',
  clinical: true,
  en: {
    heading: 'Timeline',
    loading: 'Loading timeline…',
    view: 'Timeline view',
    list: 'List',
    visual: 'Visual',
    earlier: 'Earlier dates',
    later: 'Later dates',
    recorded: 'Event dates',
    period: 'Filter by recording date',
    month: '30 days',
    quarter: '90 days',
    year: '1 year',
    loaded: 'All loaded',
    noEvents: 'No loaded events in this period.',
    spacing: 'Dates are spaced by event, not elapsed time.',
    oneDay: '1 recorded date',
    range: (start: number, end: number, total: number) => `${start}–${end} of ${total} recorded dates`,
    dateGroup: (lane: string, date: string) => `${lane} on ${date}`,
    events: (count: number) => `${count} events`,
    medicationsLane: 'Medications',
    pgxLane: 'PGx reports',
    decisionsLane: 'Decisions',
    followupsLane: 'Follow-ups',
    outcomesLane: 'Outcomes',
    patientLane: 'Patient',
    added: 'Added',
    stopped: 'Stopped',
    corrected: 'Edited',
    attached: 'Report',
    verified: 'Linked',
    evaluation: 'Result',
    held: 'Held',
    recordedHolds: 'Holds on current results',
    withdrawn: 'Withdrawn',
    assessment: 'Recorded',
    scheduled: 'Scheduled',
    dismissed: 'Dismissed',
    demographics: 'Details',
    updated: (time: string) => `Updated ${time}`,
    more: 'More events',
    retry: 'Retry timeline',
    patientAdded: (date: string) => `Patient added · ${date}`,
    reportAttached: (type: string, date: string) => `Report attached: ${type} · ${date}`,
    reportLinkVerified: (date: string) => `Report confirmed as this patient's · ${date}`,
    evaluationRecorded: (disposition: string, knowledgeSetId: string, date: string) => `Evaluation recorded · ${disposition} · Knowledge set ${knowledgeSetId} · ${date}`,
    evaluationHeld: (knowledgeSetId: string, message: string, date: string) => `Evaluation recorded · held · Knowledge set ${knowledgeSetId} · Held: ${message} · ${date}`,
    decisionRecorded: (response: string, codes: string, date: string) =>
      codes ? `Decision recorded: ${response} · ${codes} · ${date}` : `Decision recorded: ${response} · ${date}`,
    decisionCorrected: (response: string, date: string) => `Decision corrected: ${response} · ${date}`,
    decisionWithdrawn: (date: string) => `Entry withdrawn · ${date}`,
    followupDocumented: (response: string, assessmentDate: string, recorded: string) => {
      const responsePart = response === '' ? '' : response === 'not-assessed' ? 'Response not assessed' : `Response: ${response}`;
      return ['Follow-up documented', responsePart, assessmentDate, `Recorded ${recorded}`].filter((part) => part !== '').join(' · ');
    },
    followupScheduled: (nextDate: string, timezone: string, recorded: string) =>
      nextDate ? `Follow-up scheduled · Next follow-up: ${nextDate} (${timezone}) · Recorded ${recorded}` : `Follow-up scheduled · Recorded ${recorded}`,
    followupRescheduled: (nextDate: string, timezone: string, recorded: string) =>
      nextDate ? `Follow-up rescheduled · Next follow-up: ${nextDate} (${timezone}) · Recorded ${recorded}` : `Follow-up rescheduled · Recorded ${recorded}`,
    followupDismissed: (recorded: string) => `Follow-up dismissed · Recorded ${recorded}`,
    followupCorrected: (response: string, assessmentDate: string, recorded: string) => {
      const responsePart = response === '' ? '' : response === 'not-assessed' ? 'Response not assessed' : `Response: ${response}`;
      return ['Follow-up corrected', responsePart, assessmentDate, `Recorded ${recorded}`].filter((part) => part !== '').join(' · ');
    },
    medicationAdded: (name: string, date: string) => `Medication added · ${name} · ${date}`,
    medicationCorrected: (name: string, date: string) => `Medication corrected · ${name} · ${date}`,
    medicationStopped: (name: string, date: string) => `Medication stopped · ${name} · ${date}`,
    demographicsRecorded: (version: string, date: string) => `Demographics recorded · Version ${version} · ${date}`,
    failed: (source: string) => `Timeline: ${source} could not be loaded.`,
    partial: (source: string) => `Timeline: only the first page of ${source} is shown.`,
    capped: (source: string) => `Timeline: ${source} reads stopped at the limit, so some events are missing.`,
  },
});

/**
 * The handover export (workflow item #13, full panel): a collapsible "Patient summary for handover" beside the SBAR export,
 * copying deterministic plain text quoted from the current results, their current decisions, and the follow-up threads.
 * Clinical wording: the Spanish needs two pharmacist signers (R7) and stays blank until the founders write it (R8).
 * Strings the spec fixes verbatim (the banner words, "scheduled, no outcome documented", the exclusions note, the footer)
 * are quoted exactly; the rest follows the SBAR panel's forms and awaits founder review with the table's Spanish.
 */
export const HANDOVER_WORDS = defineWords({
  id: 'patient-handover',
  clinical: true,
  en: {
    openButton: 'Patient summary for handover',
    closeButton: 'Close patient summary for handover',
    heading: 'Patient summary for handover',
    intro: 'Deterministic summary built only from the current results, decisions and follow-ups recorded for this patient. Not approved for clinical use.',
    copyButton: 'Copy handover summary',
    copied: 'Copied',
    copyFailed: 'Copy failed',
    copiedAnnouncement: 'Patient summary for handover copied.',
    copyFailedAnnouncement: 'Could not copy patient summary for handover.',
    loading: 'Loading handover summary…',
    failed: 'Handover summary could not be loaded.',
    retry: 'Retry handover summary',
    title: (label: string) => `Patient summary for handover — ${label}`,
    banner: 'Synthetic data only. Clinical use not approved.',
    generated: (when: string, by: string) => `Generated ${when} · Generated by ${by}`,
    resultsHeading: 'Current results',
    noResults: 'No current results recorded.',
    moreResults: 'More results exist — this summary covers the first page.',
    source: (citation: string) => `Source: ${citation}`,
    provenance: (knowledgeSetId: string, engineVersion: string, reportId: string) => `Knowledge set ${knowledgeSetId} · Engine ${engineVersion} · Report ${reportId}`,
    decisionFailed: 'Current decision could not be loaded.',
    followupsHeading: 'Follow-up outcomes',
    noFollowups: 'No follow-ups recorded yet.',
    moreFollowups: 'More follow-ups exist — this summary covers the first page.',
    scheduledNoOutcome: 'scheduled, no outcome documented',
    assessed: (date: string, response: string) => `${date} · Response: ${response}`,
    assessedNotAssessed: (date: string) => `${date} · Response not assessed`,
    nextFollowup: (date: string, timezone: string, responsible: string) => `Next follow-up: ${date} (${timezone}) · Responsible clinician: ${responsible}`,
    exclusions: 'Earlier evaluations are not included. Held results show no guidance. The what-if sandbox is not saved and is not included.',
    footer: 'Not approved for clinical use.',
    generatedAt: (when: string) => `Generated ${when}`,
  },
});
