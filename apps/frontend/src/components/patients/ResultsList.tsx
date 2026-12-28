import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { useEffect, useRef, useState } from 'react';
import type { EvaluationSummaryDto, Paginated } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { readPatientResults, RESULTS_PROCESSING_OFF, type DecisionLink } from '@/lib/clinicianDecisions';
import { SubmitError } from '@/lib/api';
import { evaluationStanding } from '@/lib/resultStatus';
import { syntheticStagingMode } from '@/lib/storageMode';
import { StandingNotices } from '@/components/StandingNotices';
import { SignedKnowledgeLabel } from '@/components/SignedKnowledgeLabel';
import { DecisionsNeeded } from './DecisionsNeeded';
import { StoredResult } from './StoredResult';

/** The result opened when a page is first read and no link named one: the first result the API marks current. */
function firstToOpen(evaluations: readonly EvaluationSummaryDto[]): string | null {
  return evaluations.find((evaluation) => !evaluationStanding(evaluation).fold && evaluation.results.length > 0)?.results[0]?.id ?? null;
}

export function ResultsList({
  patientId,
  followupBusy,
  onFollowup,
  initialResultId,
  followedLink = null,
}: {
  patientId: string;
  followupBusy: boolean;
  onFollowup: (link: DecisionLink) => void;
  /** A result a link named (`?result=`): it opens first when it is on the page read. */
  initialResultId?: string | null;
  /** New each time a link is followed here, so following a result's link again opens it again. Null when the address changed for another reason. */
  followedLink?: string | null;
}) {
  const { apiFetch } = useAuth();
  // The one result whose detail is open (specs/038 D7). It is settled when a page is first read: the result a link named, or the first
  // result of the first evaluation the API marks current. After that only the reader moves it: a re-read that finds the open result
  // withdrawn leaves it open, now marked not current, instead of taking it away.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  // Decisions are recordable in every environment that shows results, the synthetic staging included (the API opens them under
  // SYNTHETIC_ASSESSMENT there, and they document intent only). Render events still need the report pipeline, so that route is
  // not mounted in the synthetic staging.
  const renders = !syntheticStagingMode();
  const [page, setPage] = useState(1);
  const [link, setLink] = useState({ resultId: initialResultId ?? null, visit: followedLink });
  if (followedLink !== null && followedLink !== link.visit) setLink({ resultId: initialResultId ?? null, visit: followedLink });
  // The link already answered: later reads leave open what the reader has open.
  const answered = useRef<typeof link | null>(null);
  // The read just committed: updating `page` to the page a linked result was found on must not re-fetch that same page.
  const loaded = useRef<{ patientId: string; page: number; attempt: number; refresh: number; link: typeof link } | null>(null);
  const [linkMissing, setLinkMissing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A correction can land while the page is open: re-read in place (no skeleton) on focus, when the tab is shown again, and after a decision
  // write the server refused because the result changed. The time of the last read is shown so a reader can tell how fresh the list is.
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<{ list: Paginated<EvaluationSummaryDto>; readAt: Date } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const prior = loaded.current;
    if (prior && prior.patientId === patientId && prior.page === page && prior.attempt === attempt && prior.refresh === refresh && prior.link === link) return;
    const controller = new AbortController();
    // A linked result may be on any page: start from page 1 and walk until it is found, so its link never opens another drug's result in its place.
    const linked = answered.current === link ? null : link.resultId;
    const has = (list: Paginated<EvaluationSummaryDto>) => list.data.some((evaluation) => evaluation.results.some((result) => result.id === linked));
    const readPage = async (): Promise<Paginated<EvaluationSummaryDto>> => {
      const verified = new Set<string>();
      const startPage = linked ? 1 : page;
      const first = await readPatientResults(apiFetch, patientId, startPage, controller.signal, verified);
      if (!linked) return first;
      for (let list = first; ; list = await readPatientResults(apiFetch, patientId, list.meta.page + 1, controller.signal, verified)) {
        if (has(list)) return list;
        if (list.meta.page >= list.meta.totalPages) return first;
      }
    };
    readPage().then(
      (value) => {
        if (controller.signal.aborted) return;
        // A re-read on focus that now succeeds replaces an earlier error, such as processing having been off.
        setError('');
        setData({ list: value, readAt: new Date() });
        answered.current = link;
        loaded.current = { patientId, page: value.meta.page, attempt, refresh, link };
        if (linked) {
          // A result that is in no page opens nothing: another drug's result must never stand in for the one the link named.
          setLinkMissing(!has(value));
          setChosen(has(value) ? linked : null);
          setPage(value.meta.page);
        } else setChosen((current) => (current === undefined ? firstToOpen(value.data) : current));
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setError(caught instanceof SubmitError ? caught.message : 'Stored results could not be loaded. Please retry.');
      },
    );
    return () => controller.abort();
  }, [apiFetch, patientId, page, attempt, refresh, link]);
  useEffect(() => {
    const reread = () => {
      if (document.visibilityState === 'visible') setRefresh((value) => value + 1);
    };
    window.addEventListener('focus', reread);
    document.addEventListener('visibilitychange', reread);
    return () => {
      window.removeEventListener('focus', reread);
      document.removeEventListener('visibilitychange', reread);
    };
  }, []);
  function reload(next = page) {
    if (next !== page) setChosen(undefined);
    setLinkMissing(false);
    setData(null);
    setError('');
    setPage(next);
    setAttempt((value) => value + 1);
  }
  // Processing off is how this environment is set up, not a failure: said once, with no retry that could not help (specs/041 D4).
  if (error === RESULTS_PROCESSING_OFF) return <p role="status">{error}</p>;
  if (error)
    return (
      <div>
        <p role="alert">{error}</p>
        <Button variant="outline" onClick={() => reload()}>
          Retry stored results
        </Button>
      </div>
    );
  if (!data) return <ContentSkeleton label="Loading stored results…" variant="list" />;
  const selected = chosen ?? null;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Stored synthetic results. Clinical use is not approved. Decisions below document intent only.</p>
      <p className="text-sm text-muted-foreground">The stored results below are the records behind the medication check in Medications.</p>
      <p className="text-sm text-muted-foreground">Updated {data.readAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
      {linkMissing && (
        <p role="status" className="text-sm text-warning">
          The result this link names is not in this patient&apos;s stored results. None was opened in its place.
        </p>
      )}
      <DecisionsNeeded evaluations={data.list.data} />
      {data.list.data.length === 0 && <p>No stored evaluations for this patient.</p>}
      {data.list.data.map((evaluation) => {
        const standing = evaluationStanding(evaluation);
        return (
          <article key={evaluation.id} className="rounded-lg border border-border bg-panel p-4">
            <h3 className="font-medium">Evaluation · {new Date(evaluation.createdAt).toLocaleString()}</h3>
            <StandingNotices notices={standing.notices} />
            <SignedKnowledgeLabel evaluation={evaluation} />
            {!standing.fold && <p className="text-sm text-muted-foreground">Current evaluation</p>}
            {evaluation.advisory.activeDisputes > 0 && (
              <p className="text-warning">Some guideline evidence is under dispute. A result that cites it says so when you open it, and cannot take a new decision.</p>
            )}
            {evaluation.disposition === 'held' && (
              <p role="status" className="text-warning">
                Held: {evaluation.hold?.message ?? evaluation.holdCode ?? 'No interpretation available.'} {evaluation.hold?.reviewerAction}
              </p>
            )}
            {evaluation.results.map((result) => (
              <StoredResult
                key={result.id}
                evaluation={evaluation}
                result={result}
                followupBusy={followupBusy}
                onFollowup={evaluation.patientId === patientId ? onFollowup : null}
                onStale={() => setRefresh((value) => value + 1)}
                renders={renders}
                selected={selected === result.id}
                onSelect={(select) => setChosen(select ? result.id : null)}
              />
            ))}
          </article>
        );
      })}
      {data.list.meta.totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="outline" disabled={page === 1} onClick={() => reload(page - 1)}>
            Previous results
          </Button>
          <p className="text-sm">
            Page {page} of {data.list.meta.totalPages}
          </p>
          <Button variant="outline" disabled={page >= data.list.meta.totalPages} onClick={() => reload(page + 1)}>
            More results
          </Button>
        </div>
      )}
    </div>
  );
}
