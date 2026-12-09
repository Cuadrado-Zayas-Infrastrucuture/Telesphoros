import { useEffect, useState } from 'react';
import type { ReviewQueueFindingRow, StructuredPreview, StructuredRecordState } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { readStructuredPreview, readStructuredRecord, reviewFinding } from '@/lib/reviewQueue';
import { REVIEW_WORDS } from '@/lib/words/review';
import { useWords } from '@/lib/words/screens';

type FindingChoice = 'accepted-as-evidence' | 'rejected' | 'held';

/**
 * One findings row opened in place: the stored file's fingerprint and the saved-findings record, with a decision per finding. A decision says only
 * whether the stored finding matches its source; the detail then shows the recorded decision, its reason and when it was decided, and the queue
 * behind it re-reads, so the row leaves once nothing is left to review. No decision is edited in place.
 */
export function ReviewFindingsDetail({ row }: { row: ReviewQueueFindingRow }) {
  const { apiFetch } = useAuth();
  const words = useWords(REVIEW_WORDS);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: number; preview: StructuredPreview | null; record: StructuredRecordState | null; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedFinding, setSavedFinding] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([readStructuredPreview(apiFetch, row.reportId, controller.signal), readStructuredRecord(apiFetch, row.reportId, controller.signal)]).then(
      ([preview, record]) => {
        if (!controller.signal.aborted) setResult({ key: attempt, preview, record, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ key: attempt, preview: null, record: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, row.reportId, attempt]);
  const current = result?.key === attempt ? result : null;
  const preview = current?.preview ?? null;
  const record = current?.record ?? null;
  const failed = current?.failed ?? false;
  const reviewable = record?.state === 'candidate-for-review';
  const canDecide = row.canDecide && (preview?.canReview ?? true);
  const reviewStatus =
    record?.review.status === 'awaiting-review'
      ? words.reviewAwaiting
      : record?.review.status === 'in-progress'
        ? words.reviewInProgress
        : record?.review.status === 'attention'
          ? words.reviewAttention
          : record?.review.status === 'complete'
            ? words.reviewComplete
            : words.recordNotReviewable;
  const decisionWords = {
    unreviewed: words.findingNotReviewed,
    'accepted-as-evidence': words.findingAccepted,
    rejected: words.findingRejected,
    held: words.findingHeld,
  };
  const reasonWords: Record<string, string> = {
    'matches-source': words.reasonMatchesSource,
    'does-not-match-source': words.reasonDoesNotMatch,
    'source-unreadable': words.reasonSourceUnreadable,
    'needs-clarification': words.reasonNeedsClarification,
    'source-uncertain': words.reasonSourceUncertain,
  };
  const defaultReasons = { 'accepted-as-evidence': 'matches-source', rejected: 'does-not-match-source', held: 'needs-clarification' } as const;
  async function decide(findingId: string, choice: FindingChoice) {
    if (!preview || !record?.record || busy || !reviewable || !canDecide) return;
    const patientLinkDecisionId = preview.patientLink.decision?.id;
    if (!patientLinkDecisionId) return;
    setBusy(true);
    setSaveError('');
    setSavedFinding(null);
    try {
      const next = await reviewFinding(apiFetch, row.reportId, {
        requestId: crypto.randomUUID(),
        revisionId: record.record.id,
        patientId: preview.patientId,
        sha256: preview.source.sha256,
        objectVersion: preview.source.objectVersion,
        patientLinkDecisionId,
        findingId,
        decision: choice,
        reasonCode: defaultReasons[choice],
      });
      setResult({ key: attempt, preview, record: next, failed: false });
      setSavedFinding(findingId);
    } catch {
      setSaveError(words.findingDecisionFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="w-full space-y-3 border-t border-divider pt-3 text-sm">
      {failed ? (
        <>
          <p role="alert">{words.recordFailed}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setResult(null);
              setAttempt((value) => value + 1);
            }}
          >
            {words.recordRetry}
          </Button>
        </>
      ) : !preview || !record ? (
        <ContentSkeleton label={words.recordLoading} variant="list" />
      ) : (
        <>
          <p className="font-semibold">{reviewStatus}</p>
          <p className="break-all text-xs">{words.fingerprint(preview.source.sha256, preview.source.objectVersion)}</p>
          {record.state === 'not-recorded' ? (
            <p>{words.recordNotRecorded}</p>
          ) : (
            <>
              {savedFinding && <p role="status">{words.findingDecisionRecorded}</p>}
              {saveError && <p role="alert">{saveError}</p>}
              {!canDecide && reviewable && <p>{words.cannotDecideOwn}</p>}
              {!reviewable && <p className="text-muted-foreground">{words.recordNotReviewable}</p>}
              <ul aria-label={words.findingsHeading} className="divide-y divide-divider">
                {record.review.findings.map((finding) => (
                  <li key={finding.findingId} className="space-y-2 break-words py-2">
                    <p className="font-semibold">{finding.gene ?? finding.findingId}</p>
                    <p>
                      {decisionWords[finding.decision]}
                      {finding.reasonCode ? ` · ${reasonWords[finding.reasonCode] ?? finding.reasonCode}` : ''}
                    </p>
                    {finding.decidedAt && <p className="text-xs text-muted-foreground">{words.findingDecidedAt(new Date(finding.decidedAt).toLocaleString())}</p>}
                    {reviewable && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-auto min-h-control whitespace-normal"
                          disabled={busy || !canDecide}
                          onClick={() => void decide(finding.findingId, 'accepted-as-evidence')}
                        >
                          {words.findingMatches}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-auto min-h-control whitespace-normal"
                          disabled={busy || !canDecide}
                          onClick={() => void decide(finding.findingId, 'rejected')}
                        >
                          {words.findingDoesNotMatch}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-auto min-h-control whitespace-normal"
                          disabled={busy || !canDecide}
                          onClick={() => void decide(finding.findingId, 'held')}
                        >
                          {words.findingHold}
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {/* Closing is the row's own toggle above: it re-reads the section, so the decided row has left by the time the list shows again. */}
        </>
      )}
    </div>
  );
}
