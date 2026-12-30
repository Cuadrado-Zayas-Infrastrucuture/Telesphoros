import {
  CDR_CODE_LABELS,
  drugPresentation,
  type ClinicianDecisionHistoryDto,
  type EvaluationSummaryDto,
  type FollowupDto,
  type FollowupList,
  type Paginated,
  type PatientDto,
  type PatientLinkDto,
  type PatientMedicationDto,
  type ReportDto,
} from '@telesphoros/shared-types';
import { decisionLabels } from './clinicianDecisions';
import { holdsOf, holdLine } from './heldResults';
import { when } from './formatWhen';
import type { DemographicsRead } from './patientDemographics';
import type { Words } from './words/defineWords';
import type { TIMELINE_WORDS } from './words/patient';

/**
 * The patient timeline (workflow item #11, first slice): pure event assembly, no JSX. A timeline is a view over the same entries, never a
 * second copy of the record — each event quotes the record it came from and links to its section, which stays the authority. Nothing here
 * changes clinical logic, generates a recommendation, or infers anything.
 *
 * Ordering (spec §4b): newest first; ties break by a fixed event-type order, so the order is deterministic. The patient-added event comes
 * first among ties: it is the earliest thing that can happen to a patient, and the spec's tie list omits it.
 */
export type TimelineEventKind = 'patient-added' | 'report-attached' | 'report-link-verified' | 'evaluation-recorded' | 'decision' | 'follow-up' | 'medication' | 'demographics';

/** One timeline row: its words already composed, and where it links. A `?result=` link also scrolls the results into view (see `showResults`). */
export interface TimelineEvent {
  kind: TimelineEventKind;
  /** Short visual label derived from the structured entry, never parsed from its sentence. */
  marker: string;
  assessment?: boolean;
  currentHolds?: string[];
  /** The record time the event is ordered by. */
  at: string;
  key: string;
  text: string;
  /** Null for the patient-added row: the entry is the page itself, so there is nowhere to link. */
  href: string | null;
  showResults: boolean;
}

/** A source the timeline reads, by the name its failure, partial and cap lines use. */
export type TimelineSourceKey = 'evaluations' | 'decisions' | 'followups' | 'followupHistory' | 'medications' | 'medicationVersions' | 'reports' | 'reportLinks';

/** The fixed name each source is called by in a timeline line. */
export const TIMELINE_SOURCE_NAMES: Record<TimelineSourceKey, string> = {
  evaluations: 'stored results',
  decisions: 'decision history',
  followups: 'follow-ups',
  followupHistory: 'follow-up history',
  medications: 'medications',
  medicationVersions: 'medication versions',
  reports: 'reports',
  reportLinks: 'report links',
};

/** Events per timeline page; "More events" loads the next page. */
export const TIMELINE_PAGE_SIZE = 20;

export type TimelineWords = Words<(typeof TIMELINE_WORDS)['en']>;

/** What the timeline was given: page-1 reads, per-item reads, and what each of them could not answer. */
export interface TimelineInput {
  patient: PatientDto;
  /** The demographics read the page already made; versions are its rows. */
  demographics: DemographicsRead;
  /** Page 1 of the reports list, newest first; null when the read failed. */
  reports: Paginated<ReportDto> | null;
  /** One link read per report on page 1. */
  links: readonly PatientLinkDto[];
  /** Page 1 of the stored results; null when the read failed. */
  evaluations: Paginated<EvaluationSummaryDto> | null;
  /** One decision history per result on page 1; empty in the synthetic staging, where decisions are switched off. */
  decisions: readonly ClinicianDecisionHistoryDto[];
  /** Page 1 of the follow-ups list; null when the read failed. */
  followups: FollowupList | null;
  /** One history per follow-up thread on page 1 (every version its own row). A thread whose history could not be read still contributes its list item below. */
  followupHistories: readonly FollowupDto[];
  /** The current medication versions; null when the read failed. */
  medications: readonly PatientMedicationDto[] | null;
  /** The earlier versions of the current entries, one read per version. */
  medicationVersions: readonly PatientMedicationDto[];
  failures: readonly TimelineSourceKey[];
  partials: readonly TimelineSourceKey[];
  capped: readonly TimelineSourceKey[];
}

export interface TimelineBuild {
  events: TimelineEvent[];
  failureLines: string[];
  partialLines: string[];
  cappedLines: string[];
}

/** Tie-break order among events at the same time (spec §4b, with patient-added first). */
const TIE_ORDER: Record<TimelineEventKind, number> = {
  'patient-added': 0,
  'report-attached': 1,
  'report-link-verified': 2,
  'evaluation-recorded': 3,
  decision: 4,
  'follow-up': 5,
  medication: 6,
  demographics: 7,
};

function sortTimeline(events: TimelineEvent[]): TimelineEvent[] {
  return [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || TIE_ORDER[a.kind] - TIE_ORDER[b.kind]);
}

export function buildTimeline(input: TimelineInput, words: TimelineWords): TimelineBuild {
  const events: TimelineEvent[] = [];
  const add = (event: TimelineEvent) => events.push(event);

  add({
    kind: 'patient-added',
    marker: words.added,
    at: input.patient.createdAt,
    key: 'patient-added',
    text: words.patientAdded(when(input.patient.createdAt)),
    href: null,
    showResults: false,
  });

  if (input.reports) {
    for (const report of input.reports.data) {
      add({
        kind: 'report-attached',
        marker: words.attached,
        at: report.createdAt,
        key: `report-${report.id}`,
        // The list row carries no uploader and no upload time beyond `createdAt`: the row is the stored type and that time.
        text: words.reportAttached(report.type, when(report.createdAt)),
        href: '/reports',
        showResults: false,
      });
    }
  }
  for (const link of input.links) {
    // An event only when the link is verified for the file the report holds now: a verified state, a decision, a verified decision, and no staleness.
    if (link.state !== 'verified' || link.decision === null || link.decision.decision !== 'verified' || link.staleDecision) continue;
    add({
      kind: 'report-link-verified',
      marker: words.verified,
      at: link.decision.createdAt,
      key: `link-${link.reportId}`,
      text: words.reportLinkVerified(when(link.decision.createdAt)),
      href: '/reports',
      showResults: false,
    });
  }
  if (input.evaluations) {
    for (const evaluation of input.evaluations.data) {
      const firstResult = evaluation.results[0];
      const holds = holdsOf(evaluation);
      add({
        kind: 'evaluation-recorded',
        marker: holds.length ? words.held : words.evaluation,
        currentHolds: evaluation.current ? holds.map((hold) => holdLine(hold)) : [],
        at: evaluation.createdAt,
        key: `evaluation-${evaluation.id}`,
        // The disposition is the record's own word ('evaluated' | 'held'); a held evaluation appends its hold's fixed message.
        text:
          evaluation.disposition === 'held' && evaluation.hold
            ? words.evaluationHeld(evaluation.knowledgeSetId, evaluation.hold.message, when(evaluation.createdAt))
            : words.evaluationRecorded(evaluation.disposition, evaluation.knowledgeSetId, when(evaluation.createdAt)),
        href: firstResult ? `?result=${encodeURIComponent(firstResult.id)}` : '#patient-results',
        showResults: Boolean(firstResult),
      });
    }
  }
  for (const history of input.decisions) {
    for (const entry of history.entries) {
      const href = `?result=${encodeURIComponent(entry.resultId)}`;
      if (entry.entryKind === 'entered-in-error') {
        add({
          kind: 'decision',
          marker: words.withdrawn,
          at: entry.createdAt,
          key: `decision-${entry.id}`,
          text: words.decisionWithdrawn(when(entry.createdAt)),
          href,
          showResults: true,
        });
        continue;
      }
      // Ordered and displayed by `createdAt`, the record time — not `occurredAt`, which is when the clinician says the decision was made.
      if (entry.response === null) continue; // A decision or amendment without a response cannot be worded without inventing one.
      const label = decisionLabels[entry.response];
      if (entry.entryKind === 'amendment') {
        add({
          kind: 'decision',
          marker: words.corrected,
          at: entry.createdAt,
          key: `decision-${entry.id}`,
          text: words.decisionCorrected(label, when(entry.createdAt)),
          href,
          showResults: true,
        });
      } else {
        const codes = entry.detailCodes.map((code) => CDR_CODE_LABELS[code]).join(' · ');
        add({
          kind: 'decision',
          marker: label,
          at: entry.createdAt,
          key: `decision-${entry.id}`,
          text: words.decisionRecorded(label, codes, when(entry.createdAt)),
          href,
          showResults: true,
        });
      }
    }
  }
  // Every version its own row: the per-thread histories first, then the list item of any thread whose history could not be read, so its latest
  // version is still here. A list item that duplicates a history entry (the current version) is dropped by id below.
  const historyThreads = new Set(input.followupHistories.map((entry) => entry.threadId));
  const followupEntries = [...input.followupHistories, ...(input.followups?.items ?? []).filter((item) => !historyThreads.has(item.threadId))];
  const seenFollowups = new Set<string>();
  for (const entry of followupEntries) {
    if (seenFollowups.has(entry.id)) continue;
    seenFollowups.add(entry.id);
    const recorded = when(entry.createdAt);
    const href = `?followup=${encodeURIComponent(entry.threadId)}#followups`;
    // Ordered by `createdAt`; the row shows the assessment date, where the entry has one.
    if (entry.action === 'document') {
      add({
        kind: 'follow-up',
        marker: words.assessment,
        assessment: entry.assessment !== null,
        at: entry.createdAt,
        key: `followup-${entry.id}`,
        text: entry.assessment ? words.followupDocumented(entry.assessment.response, entry.assessment.date, recorded) : words.followupDocumented('', '', recorded),
        href,
        showResults: false,
      });
    } else if (entry.action === 'amend') {
      // 'amend' is not in the spec's event table, but every version is its own row: a correction gets one, worded as a correction.
      add({
        kind: 'follow-up',
        marker: words.corrected,
        assessment: entry.assessment !== null,
        at: entry.createdAt,
        key: `followup-${entry.id}`,
        text: entry.assessment ? words.followupCorrected(entry.assessment.response, entry.assessment.date, recorded) : words.followupCorrected('', '', recorded),
        href,
        showResults: false,
      });
    } else if (entry.action === 'schedule' || entry.action === 'reschedule') {
      const text = entry.next
        ? entry.action === 'schedule'
          ? words.followupScheduled(entry.next.date, entry.next.timezone, recorded)
          : words.followupRescheduled(entry.next.date, entry.next.timezone, recorded)
        : entry.action === 'schedule'
          ? words.followupScheduled('', '', recorded)
          : words.followupRescheduled('', '', recorded);
      add({ kind: 'follow-up', marker: words.scheduled, at: entry.createdAt, key: `followup-${entry.id}`, text, href, showResults: false });
    } else {
      add({ kind: 'follow-up', marker: words.dismissed, at: entry.createdAt, key: `followup-${entry.id}`, text: words.followupDismissed(recorded), href, showResults: false });
    }
  }
  const seenMedications = new Set<string>();
  const medicationRows = [...(input.medications ?? []), ...input.medicationVersions];
  for (const entry of medicationRows) {
    const versionKey = `${entry.entryId}:${entry.version}`;
    if (seenMedications.has(versionKey)) continue;
    seenMedications.add(versionKey);
    const name = drugPresentation({ name: entry.name }).displayName;
    const text =
      entry.version === 1
        ? words.medicationAdded(name, when(entry.createdAt))
        : entry.status === 'stopped'
          ? words.medicationStopped(name, when(entry.createdAt))
          : words.medicationCorrected(name, when(entry.createdAt));
    add({
      kind: 'medication',
      marker: entry.version === 1 ? words.added : entry.status === 'stopped' ? words.stopped : words.corrected,
      at: entry.createdAt,
      key: `medication-${versionKey}`,
      text,
      href: '#medications-heading',
      showResults: false,
    });
  }
  if (input.demographics.kind === 'found') {
    for (const version of input.demographics.value.versions) {
      add({
        kind: 'demographics',
        marker: words.demographics,
        at: version.createdAt,
        key: `demographics-v${version.version}`,
        text: words.demographicsRecorded(String(version.version), when(version.createdAt)),
        href: '#demographics-heading',
        showResults: false,
      });
    }
  }
  const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];
  return {
    events: sortTimeline(events),
    failureLines: unique(input.failures).map((source) => words.failed(TIMELINE_SOURCE_NAMES[source])),
    partialLines: unique(input.partials).map((source) => words.partial(TIMELINE_SOURCE_NAMES[source])),
    cappedLines: unique(input.capped).map((source) => words.capped(TIMELINE_SOURCE_NAMES[source])),
  };
}

/** The events on screen for a visible count of `TIMELINE_PAGE_SIZE`, then twenty more per "More events". */
export function pageTimeline(events: readonly TimelineEvent[], visible: number): { shown: readonly TimelineEvent[]; hasMore: boolean } {
  return { shown: events.slice(0, visible), hasMore: events.length > visible };
}
