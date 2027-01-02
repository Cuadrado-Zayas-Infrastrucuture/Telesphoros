import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import type { ApiFetch } from '@/lib/api';
import { REVIEW_QUEUE_PAGE_SIZE, readFindingsQueue, readPatientLinkQueue, readQuarantine, type ReviewQueuePage } from '@/lib/reviewQueue';
import { REVIEW_WORDS } from '@/lib/words/review';
import { useWords } from '@/lib/words/screens';
import type { QuarantineEntryDto, ReviewQueueFindingRow, ReviewQueuePatientLinkRow } from '@telesphoros/shared-types';
import { ReviewFindingsDetail } from './ReviewFindingsDetail';
import { ReviewPatientLinkDetail } from './ReviewPatientLinkDetail';
import { ReviewQuarantineDetail } from './ReviewQuarantineDetail';

type OpenRow = { kind: 'link'; row: ReviewQueuePatientLinkRow } | { kind: 'findings'; row: ReviewQueueFindingRow } | { kind: 'quarantine'; row: QuarantineEntryDto };

/** One queue section's read, in the held-results pattern: a keyed result so a stale read never shows as the current page. */
function useReviewSection<T>(read: (apiFetch: ApiFetch, page: number, signal: AbortSignal) => Promise<ReviewQueuePage<T>>, page: number, attempt: number) {
  const { apiFetch } = useAuth();
  const [result, setResult] = useState<{ key: string; section: ReviewQueuePage<T> | null; failed: boolean } | null>(null);
  const key = `${page}:${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    read(apiFetch, page, controller.signal).then(
      (section) => {
        if (!controller.signal.aborted) setResult({ key, section, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ key, section: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, page, attempt, key, read]);
  const current = result?.key === key ? result : null;
  return { section: current?.section ?? null, failed: current?.failed ?? false };
}

/**
 * The production review surface's queue (workflow item #4, spec 04): one page with the capture, patient-link, finding and quarantine sections.
 * Each section reads on its own, oldest first, with its own empty and off states; a row opens its evidence and decision controls in place, and a
 * decided row leaves the queue on the next read. The queue never shows a clinical value: no gene result, no recommendation, no report text. A
 * receipt row shows its hold reasons verbatim: the state the result is held for, not a clinical value.
 */
export function ReviewQueue() {
  const words = useWords(REVIEW_WORDS);
  const [linksPage, setLinksPage] = useState(1);
  const [findingsPage, setFindingsPage] = useState(1);
  const [quarantinePage, setQuarantinePage] = useState(1);
  const [linksAttempt, setLinksAttempt] = useState(0);
  const [findingsAttempt, setFindingsAttempt] = useState(0);
  const [quarantineAttempt, setQuarantineAttempt] = useState(0);
  const [open, setOpen] = useState<OpenRow | null>(null);
  const links = useReviewSection(readPatientLinkQueue, linksPage, linksAttempt);
  const findings = useReviewSection(readFindingsQueue, findingsPage, findingsAttempt);
  const quarantine = useReviewSection(readQuarantine, quarantinePage, quarantineAttempt);
  const linkStatus = { 'awaiting-review': words.reviewAwaiting, 'in-progress': words.reviewInProgress, attention: words.reviewAttention };
  const linkState = { unverified: words.linkUnverified, verified: words.linkVerified, rejected: words.linkRejected };
  const rejectLabels: Record<string, string> = {
    'different-person': words.basisDifferentPerson,
    'identifier-conflict': words.basisIdentifierConflict,
    'cannot-establish': words.basisCannotEstablish,
  };
  function closeSection(kind: OpenRow['kind']) {
    // Closing re-reads the section, so a row decided inside the detail has left the queue by the time the list shows again.
    setOpen(null);
    if (kind === 'link') setLinksAttempt((value) => value + 1);
    else if (kind === 'findings') setFindingsAttempt((value) => value + 1);
    else setQuarantineAttempt((value) => value + 1);
  }
  function toggle(next: OpenRow) {
    if (open?.kind === next.kind && open.row.reportId === next.row.reportId) closeSection(next.kind);
    else setOpen(next);
  }
  function goLinks(page: number) {
    setOpen(null);
    setLinksPage(page);
  }
  function goFindings(page: number) {
    setOpen(null);
    setFindingsPage(page);
  }
  function goQuarantine(page: number) {
    setOpen(null);
    setQuarantinePage(page);
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{words.intro}</p>
      <section aria-label={words.capturesHeading} className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{words.capturesHeading}</h2>
        {/* D-1: the capture section is an off state with no read behind it. D-5: a rejected capture leaves the queue, awaiting a new upload — there
            is no capture behaviour in this slice to implement that on. */}
        <p className="text-muted-foreground">{words.capturesOff}</p>
        <p className="text-sm text-muted-foreground">{words.capturesRejected}</p>
      </section>
      <section aria-label={words.patientLinksHeading} className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{words.patientLinksHeading}</h2>
        {links.failed ? (
          <>
            <p role="alert">{words.failedLinks}</p>
            <Button variant="outline" className="self-start" onClick={() => setLinksAttempt((value) => value + 1)}>
              {words.retryLinks}
            </Button>
          </>
        ) : !links.section ? (
          <ContentSkeleton label={words.loadingLinks} variant="message" />
        ) : links.section.state === 'off' ? (
          <p className="text-muted-foreground">{words.offLinks}</p>
        ) : (
          <>
            <p>{words.linksCount(String(links.section.total))}</p>
            {links.section.rows.length === 0 ? (
              <p role="status">{words.emptyLinks}</p>
            ) : (
              <ul className="divide-y divide-border">
                {links.section.rows.map((row) => {
                  const isOpen = open?.kind === 'link' && open.row.reportId === row.reportId;
                  return (
                    <li key={row.reportId} className="flex flex-col items-start gap-1 py-3">
                      <Link
                        className="inline-flex min-h-control items-center font-medium text-primary underline-offset-2 wrap-anywhere hover:underline"
                        to={`/patients/${row.patientId}`}
                        aria-label={words.openPatientFor(row.patientLabel)}
                      >
                        <span className="slashed-zero">{row.patientLabel}</span>
                      </Link>
                      <p className="text-sm text-muted-foreground">
                        {linkState[row.linkState]}
                        {row.staleDecision ? ` — ${words.staleDecision}` : ''}
                      </p>
                      <p className="text-xs text-muted-foreground">{words.uploaded(new Date(row.uploadedAt).toLocaleDateString())}</p>
                      {!row.canDecide && <p className="text-sm">{words.waitingForAnother}</p>}
                      <Button
                        variant="outline"
                        size="sm"
                        className="self-start"
                        aria-expanded={isOpen}
                        aria-label={isOpen ? words.closeReview : words.openFor(row.patientLabel)}
                        onClick={() => toggle({ kind: 'link', row })}
                      >
                        {isOpen ? words.closeReview : words.openReview}
                      </Button>
                      {isOpen && <ReviewPatientLinkDetail key={row.reportId} row={row} />}
                    </li>
                  );
                })}
              </ul>
            )}
            {(linksPage > 1 || linksPage * REVIEW_QUEUE_PAGE_SIZE < links.section.total) && (
              <div className="flex gap-2">
                <Button variant="outline" disabled={linksPage === 1} onClick={() => goLinks(linksPage - 1)}>
                  {words.previous}
                </Button>
                <Button variant="outline" disabled={linksPage * REVIEW_QUEUE_PAGE_SIZE >= links.section.total} onClick={() => goLinks(linksPage + 1)}>
                  {words.moreLinks}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
      <section aria-label={words.findingsHeading} className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{words.findingsHeading}</h2>
        {findings.failed ? (
          <>
            <p role="alert">{words.failedFindings}</p>
            <Button variant="outline" className="self-start" onClick={() => setFindingsAttempt((value) => value + 1)}>
              {words.retryFindings}
            </Button>
          </>
        ) : !findings.section ? (
          <ContentSkeleton label={words.loadingFindings} variant="message" />
        ) : findings.section.state === 'off' ? (
          <p className="text-muted-foreground">{words.offFindings}</p>
        ) : (
          <>
            <p>{words.findingsCount(String(findings.section.total))}</p>
            {findings.section.rows.length === 0 ? (
              <p role="status">{words.emptyFindings}</p>
            ) : (
              <ul className="divide-y divide-border">
                {findings.section.rows.map((row) => {
                  // A receipt row is the wait before findings exist: it states the result arrived and awaits structured entry, with no
                  // detail to open and no decision to record.
                  if ('receiptId' in row) {
                    return (
                      <li key={row.receiptId} className="flex flex-col items-start gap-1 py-3">
                        <Link
                          className="inline-flex min-h-control items-center font-medium text-primary underline-offset-2 wrap-anywhere hover:underline"
                          to={`/patients/${row.patientId}`}
                          aria-label={words.openPatientFor(row.patientLabel)}
                        >
                          <span className="slashed-zero">{row.patientLabel}</span>
                        </Link>
                        <p className="text-sm text-muted-foreground">{row.entryState === 'held' ? words.receiptHeldNote : words.receiptReadyNote}</p>
                        {row.holdReasons.map((hold, index) => (
                          <p key={index} className="text-sm text-muted-foreground">
                            {hold.code}
                            {hold.path ? ` · ${hold.path}` : ''} — {hold.message}
                          </p>
                        ))}
                        <p className="text-sm text-muted-foreground">{words.receiptEntryNote}</p>
                        <p className="text-xs text-muted-foreground">{words.received(new Date(row.receivedAt).toLocaleDateString())}</p>
                      </li>
                    );
                  }
                  const isOpen = open?.kind === 'findings' && open.row.reportId === row.reportId;
                  return (
                    <li key={row.reportId} className="flex flex-col items-start gap-1 py-3">
                      <Link
                        className="inline-flex min-h-control items-center font-medium text-primary underline-offset-2 wrap-anywhere hover:underline"
                        to={`/patients/${row.patientId}`}
                        aria-label={words.openPatientFor(row.patientLabel)}
                      >
                        <span className="slashed-zero">{row.patientLabel}</span>
                      </Link>
                      <p className="text-sm text-muted-foreground">{linkStatus[row.reviewStatus]}</p>
                      <p className="text-sm text-muted-foreground">{words.findingsRemaining(String(row.unreviewedFindings), String(row.totalFindings))}</p>
                      {row.heldFindings > 0 && <p className="text-sm text-muted-foreground">{words.heldFindings(String(row.heldFindings))}</p>}
                      <p className="text-xs text-muted-foreground">{words.uploaded(new Date(row.uploadedAt).toLocaleDateString())}</p>
                      {!row.canDecide && <p className="text-sm">{words.waitingForAnother}</p>}
                      <Button
                        variant="outline"
                        size="sm"
                        className="self-start"
                        aria-expanded={isOpen}
                        aria-label={isOpen ? words.closeReview : words.openFor(row.patientLabel)}
                        onClick={() => toggle({ kind: 'findings', row })}
                      >
                        {isOpen ? words.closeReview : words.openReview}
                      </Button>
                      {isOpen && <ReviewFindingsDetail key={row.reportId} row={row} />}
                    </li>
                  );
                })}
              </ul>
            )}
            {(findingsPage > 1 || findingsPage * REVIEW_QUEUE_PAGE_SIZE < findings.section.total) && (
              <div className="flex gap-2">
                <Button variant="outline" disabled={findingsPage === 1} onClick={() => goFindings(findingsPage - 1)}>
                  {words.previous}
                </Button>
                <Button variant="outline" disabled={findingsPage * REVIEW_QUEUE_PAGE_SIZE >= findings.section.total} onClick={() => goFindings(findingsPage + 1)}>
                  {words.moreFindings}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
      <section aria-label={words.quarantineHeading} className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{words.quarantineHeading}</h2>
        {quarantine.failed ? (
          <>
            <p role="alert">{words.failedQuarantine}</p>
            <Button variant="outline" className="self-start" onClick={() => setQuarantineAttempt((value) => value + 1)}>
              {words.retryQuarantine}
            </Button>
          </>
        ) : !quarantine.section ? (
          <ContentSkeleton label={words.loadingQuarantine} variant="message" />
        ) : quarantine.section.state === 'off' ? (
          <p className="text-muted-foreground">{words.offQuarantine}</p>
        ) : (
          <>
            <p>{words.quarantineCount(String(quarantine.section.total))}</p>
            {quarantine.section.rows.length === 0 ? (
              <p role="status">{words.emptyQuarantine}</p>
            ) : (
              <ul className="divide-y divide-border">
                {quarantine.section.rows.map((row) => {
                  const isOpen = open?.kind === 'quarantine' && open.row.reportId === row.reportId;
                  return (
                    <li key={row.reportId} className="flex flex-col items-start gap-1 py-3">
                      <Link
                        className="inline-flex min-h-control items-center font-medium text-primary underline-offset-2 wrap-anywhere hover:underline"
                        to={`/patients/${row.patientId}`}
                        aria-label={words.openPatientFor(row.patientId)}
                      >
                        {/* The quarantine read carries no patient label, so the row shows the identifier, as the held queue does when a label cannot be read. */}
                        <span className="font-mono text-xs">{row.patientId}</span>
                      </Link>
                      <p className="text-sm text-muted-foreground">{row.basisCode ? words.rejectedBasis(rejectLabels[row.basisCode] ?? row.basisCode) : words.linkRejected}</p>
                      <p className="text-xs text-muted-foreground">{words.rejectedAt(new Date(row.rejectedAt).toLocaleDateString())}</p>
                      <p className="text-sm text-muted-foreground">{words.activeEvaluations(String(row.activeEvaluationIds.length))}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="self-start"
                        aria-expanded={isOpen}
                        aria-label={isOpen ? words.closeReview : words.openFor(row.patientId)}
                        onClick={() => toggle({ kind: 'quarantine', row })}
                      >
                        {isOpen ? words.closeReview : words.openReview}
                      </Button>
                      {isOpen && <ReviewQuarantineDetail key={row.reportId} row={row} />}
                    </li>
                  );
                })}
              </ul>
            )}
            {(quarantinePage > 1 || quarantinePage * REVIEW_QUEUE_PAGE_SIZE < quarantine.section.total) && (
              <div className="flex gap-2">
                <Button variant="outline" disabled={quarantinePage === 1} onClick={() => goQuarantine(quarantinePage - 1)}>
                  {words.previous}
                </Button>
                <Button variant="outline" disabled={quarantinePage * REVIEW_QUEUE_PAGE_SIZE >= quarantine.section.total} onClick={() => goQuarantine(quarantinePage + 1)}>
                  {words.moreQuarantine}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
