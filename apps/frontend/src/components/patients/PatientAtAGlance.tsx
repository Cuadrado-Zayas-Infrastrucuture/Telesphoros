import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { useFollowups } from '@/hooks/useFollowups';
import { currentDecisionEntry, decisionStanding, readDecisionHistory, readPatientResults } from '@/lib/clinicianDecisions';
import { DECISION_WORDS } from '@/lib/genomicProfileWords';
import { readMedications } from '@/lib/patientMedications';
import { evaluationStanding } from '@/lib/resultStatus';
import { syntheticStagingMode } from '@/lib/storageMode';
import type { EvaluationSummaryDto } from '@telesphoros/shared-types';

/**
 * One compact line under the patient-page heading: the counts the page's own sections already show — current results, held
 * evaluations, decisions recorded, the next follow-up due, active medications — each a link to its section. It makes only reads
 * the page already makes (the results list's, the decision histories', the follow-ups', the medications'), and it shows nothing
 * until they have all settled: a count a read could not supply is left out rather than shown as zero, and a strip with nothing
 * to show renders nothing. In the synthetic staging, where decisions are not switched on, the decisions item says so in the
 * product's own words instead of counting.
 */
export function PatientAtAGlance({ patientId }: { patientId: string }) {
  const { apiFetch } = useAuth();
  const [results, setResults] = useState<{ current: number; held: number } | null>(null);
  const [resultsDone, setResultsDone] = useState(false);
  const [decisions, setDecisions] = useState<number | 'off' | null>(null);
  const [decisionsDone, setDecisionsDone] = useState(false);
  const [medications, setMedications] = useState<number | null>(null);
  const [medicationsDone, setMedicationsDone] = useState(false);
  const followups = useFollowups(patientId);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      try {
        const evaluations: EvaluationSummaryDto[] = [];
        let page = 1;
        let totalPages = 1;
        do {
          const list = await readPatientResults(apiFetch, patientId, page, controller.signal);
          evaluations.push(...list.data);
          totalPages = list.meta.totalPages;
          page += 1;
        } while (page <= totalPages);
        if (cancelled) return;
        const current = evaluations.filter((evaluation) => !evaluationStanding(evaluation).fold);
        const held = evaluations.filter((evaluation) => evaluation.disposition === 'held').length;
        setResults({ current: current.reduce((sum, evaluation) => sum + evaluation.results.length, 0), held });
        if (syntheticStagingMode()) {
          setDecisions('off');
          return;
        }
        const candidates = current.flatMap((evaluation) =>
          evaluation.results.filter((result) => decisionStanding(evaluation, result).open).map((result) => ({ evaluation, result })),
        );
        const histories = await Promise.all(
          candidates.map(async ({ evaluation, result }) => {
            try {
              return await readDecisionHistory(apiFetch, result.id, evaluation.id, patientId, controller.signal);
            } catch {
              return null;
            }
          }),
        );
        if (cancelled) return;
        // A history that could not be read leaves the count unknown rather than partial.
        setDecisions(
          histories.reduce<number | null>((count, history) => {
            if (count === null || history === null) return null;
            return count + (currentDecisionEntry(history) !== null ? 1 : 0);
          }, 0),
        );
      } catch {
        if (!cancelled) {
          setResults(null);
          setDecisions(null);
        }
      } finally {
        if (!cancelled) {
          setResultsDone(true);
          setDecisionsDone(true);
        }
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [apiFetch, patientId]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      try {
        const items = await readMedications(apiFetch, patientId, controller.signal);
        if (!cancelled) setMedications(items.filter((item) => item.status === 'active').length);
      } catch {
        if (!cancelled) setMedications(null);
      } finally {
        if (!cancelled) setMedicationsDone(true);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [apiFetch, patientId]);

  const settled = resultsDone && decisionsDone && medicationsDone && !followups.loading;
  if (!settled) return null;
  const nextFollowup = followups.data?.items.flatMap((item) => (item.next ? [item.next.date] : [])).sort()[0] ?? null;
  const linkClass = 'font-medium text-primary underline-offset-2 hover:underline';
  const items: ReactNode[] = [];
  if (results) {
    items.push(
      <a key="results" href="#patient-results" className={linkClass}>
        {results.current} current {results.current === 1 ? 'result' : 'results'}
      </a>,
    );
    items.push(
      <a key="held" href="#patient-results" className={linkClass}>
        {results.held} held
      </a>,
    );
  }
  if (decisions === 'off') items.push(<span key="decisions">{DECISION_WORDS.off}</span>);
  else if (decisions !== null)
    items.push(
      <a key="decisions" href="#patient-results" className={linkClass}>
        {decisions} {decisions === 1 ? 'decision' : 'decisions'} recorded
      </a>,
    );
  if (nextFollowup)
    items.push(
      <a key="followup" href="#followups" className={linkClass}>
        Next follow-up due {nextFollowup}
      </a>,
    );
  if (medications !== null)
    items.push(
      <a key="medications" href="#medications-heading" className={linkClass}>
        {medications} active {medications === 1 ? 'medication' : 'medications'}
      </a>,
    );
  if (items.length === 0) return null;
  return (
    <nav aria-label="Patient at a glance" className="text-sm">
      <p className="text-muted-foreground">
        {items.map((item, index) => (
          <Fragment key={index}>
            {index > 0 ? ' · ' : null}
            {item}
          </Fragment>
        ))}
      </p>
    </nav>
  );
}
