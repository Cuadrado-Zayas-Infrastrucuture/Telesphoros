import { type Ref, useState } from 'react';
import { ClipboardCheck, TriangleAlert } from 'lucide-react';
import type { StructuredPreview, StructuredRecordState } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { SourceComparison } from './SourceComparison';

const reviewLabels: Record<StructuredRecordState['review']['status'], string> = {
  'not-reviewable': 'Not open for findings review',
  'awaiting-review': 'Awaiting independent review',
  'in-progress': 'Findings review in progress',
  attention: 'Findings review needs attention',
  complete: 'Findings review complete',
};
const outstanding: Record<StructuredRecordState['review']['outstanding'][number], string> = {
  'review-findings': 'Check each saved finding against its source.',
  'reopen-held-findings': 'Findings on hold need a new decision once the question is answered.',
  'resolve-source-conflict': 'Choose between the conflicting sources, or record that none is usable.',
  'await-new-source': 'Wait for a new or corrected laboratory source.',
  'recheck-changed-binding': 'A stored source or patient link changed. Recheck the source history.',
};
const decisions = {
  unreviewed: 'Not reviewed',
  'accepted-as-evidence': 'Matches its source',
  rejected: 'Does not match its source',
  held: 'On hold for clarification',
};
const words = (value: string | null) => (value ? value.replace(/-/g, ' ') : 'not stated');

export type FindingChoice = 'accepted-as-evidence' | 'rejected' | 'held';
export type SourceChoice = { outcome: 'use-revision'; revisionId: string } | { outcome: 'none-usable' } | { outcome: 'keep-held' };

/**
 * Independent review of stored findings and explicit handling of conflicting sources. A decision here says only whether a stored finding
 * matches its source: uncertainty stays attached, and nothing here is an interpretation or a prescribing recommendation.
 */
export function StructuredFindingsReview({
  reviewFocus,
  state,
  source,
  canReview,
  busy,
  thisReportId,
  onFinding,
  onSources,
}: {
  reviewFocus: Ref<HTMLHeadingElement>;
  state: StructuredRecordState;
  source: StructuredPreview['laboratoryReport'];
  canReview: boolean;
  busy: boolean;
  thisReportId: string;
  onFinding: (findingId: string, choice: FindingChoice) => void;
  onSources: (choice: SourceChoice) => void;
}) {
  const { review, conflict } = state;
  const [pick, setPick] = useState('');
  if (!state.record) return null;
  const reviewed = review.findings.filter((f) => f.decision !== 'unreviewed').length;
  const reviewable = state.state === 'candidate-for-review';
  const next = reviewable && canReview ? review.findings.find((f) => f.decision === 'unreviewed') : null;
  const resolving = conflict !== null && conflict.resolution === null && state.state === 'held' && !state.reasons.includes('source-or-review-changed');
  const named = (id: string) => state.history.find((h) => h.id === id);
  function submit() {
    if (pick === 'none') onSources({ outcome: 'none-usable' });
    else if (pick === 'hold') onSources({ outcome: 'keep-held' });
    else if (pick) onSources({ outcome: 'use-revision', revisionId: pick });
  }
  return (
    <div className="space-y-2 border-t border-divider pt-2" role="group" aria-label="Findings review">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 tabIndex={-1} ref={next ? undefined : reviewFocus} className="flex items-center gap-2 text-base font-semibold">
          <ClipboardCheck aria-hidden="true" className="size-5" />
          {reviewLabels[review.status]}
        </h3>
        {review.findings.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <progress className="review-progress h-1.5 w-20" aria-label="Findings reviewed" value={reviewed} max={review.findings.length} />
            <span className="text-sm font-medium text-muted-foreground tabular-nums" aria-live="polite">
              {reviewed} of {review.findings.length} reviewed
            </span>
          </div>
        )}
      </div>
      {reviewable && !canReview && <p className="rounded-lg bg-surface p-3">A reviewer who did not upload or save this evidence records the findings review.</p>}
      {review.outstanding.length > 0 && (
        <ul aria-label="Outstanding actions" className="space-y-1">
          {review.outstanding.map((action) => (
            <li key={action}>{outstanding[action]}</li>
          ))}
        </ul>
      )}
      {conflict && conflict.resolution && (
        <p>
          Source decision recorded:{' '}
          {conflict.resolution.outcome === 'use-revision'
            ? `${named(conflict.resolution.chosenRevisionId ?? '')?.laboratoryReportId ?? 'one source'} selected; the others stay in history and are not used.`
            : conflict.resolution.outcome === 'none-usable'
              ? 'none of the conflicting sources is usable.'
              : 'kept on hold until the laboratory clarifies.'}
        </p>
      )}
      {/* Beside the choice, for whoever can see the conflict: the sources compared, with nothing preselected (specs/038 D16). */}
      {resolving && <SourceComparison sources={conflict.revisionIds.flatMap((id) => named(id) ?? [])} thisReportId={thisReportId} />}
      {resolving && canReview && (
        <fieldset className="space-y-1" disabled={busy}>
          <legend className="font-semibold">Conflicting sources: choose one, or hold</legend>
          <p className="text-muted-foreground">Nothing is deleted. A source you do not select stays in the saved history and is not used for review.</p>
          {conflict.revisionIds.map((id) => {
            const item = named(id);
            return (
              <label key={id} className="flex min-h-control items-center gap-3 break-words">
                <input type="radio" name="source-choice" className="size-5 shrink-0" checked={pick === id} onChange={() => setPick(id)} />
                <span>
                  Use {item?.laboratoryReportId ?? 'this source'} / saved {item ? new Date(item.createdAt).toLocaleString() : ''}
                  {item?.reportId === thisReportId ? ' / This upload' : ''}
                </span>
              </label>
            );
          })}
          <label className="flex min-h-control items-center gap-3">
            <input type="radio" name="source-choice" className="size-5 shrink-0" checked={pick === 'none'} onChange={() => setPick('none')} />
            <span>None of these is usable</span>
          </label>
          <label className="flex min-h-control items-center gap-3">
            <input type="radio" name="source-choice" className="size-5 shrink-0" checked={pick === 'hold'} onChange={() => setPick('hold')} />
            <span>Keep on hold until the laboratory clarifies</span>
          </label>
          <Button className="h-auto min-h-control flex-auto whitespace-normal px-3" disabled={busy || !pick} onClick={submit}>
            Record source decision
          </Button>
        </fieldset>
      )}
      {resolving && !canReview && <p>A reviewer who did not upload or save these sources records the source decision.</p>}
      {reviewable && review.findings.some((finding) => finding.decision === 'rejected') && (
        <p className="rounded-md bg-warning-surface px-3 py-2 text-warning">A finding differs from the source. Check the laboratory report before continuing.</p>
      )}
      {reviewable &&
        source.limitations.map((text, index) => (
          <p key={index} className="flex items-start gap-2 wrap-anywhere text-warning">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {text}
          </p>
        ))}
      {review.findings.length > 0 && (
        <ul aria-label="Findings for review" className="space-y-3">
          {review.findings.map((finding) => {
            const original = source.findings.find((item) => item.id === finding.findingId && item.targetId === finding.targetId && item.gene === finding.gene);
            const repeated = review.findings.some((other) => other.gene === finding.gene && other.findingId !== finding.findingId);
            const name = repeated && finding.gene ? `${finding.gene} (${finding.targetId ?? finding.findingId})` : (finding.gene ?? finding.findingId);
            return (
              <li key={finding.findingId} className={`space-y-2 border-t py-2 wrap-anywhere ${finding === next ? 'border-primary' : 'border-divider'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 tabIndex={-1} ref={finding === next ? reviewFocus : undefined} className="scroll-mt-6 text-lg font-semibold">
                    {name}
                  </h4>
                  <span
                    className={
                      finding.decision === 'held' || finding.decision === 'rejected'
                        ? 'rounded-md bg-warning-surface px-2 py-1 font-medium text-warning'
                        : 'rounded-md bg-surface px-2 py-1 font-medium'
                    }
                  >
                    {decisions[finding.decision]}
                  </span>
                </div>
                <div className="@container space-y-2">
                  <p className="text-base font-medium">
                    <span className="text-sm font-normal text-muted-foreground">Lab call </span>
                    {original?.reportedCall?.originalText ?? 'No reported call'}
                  </p>
                  <dl className="grid gap-x-3 gap-y-1 rounded-md bg-surface px-3 py-2 @lg:grid-cols-3">
                    {(
                      [
                        ['Coverage', finding.coverage],
                        ['analytical result', finding.analyticalState],
                        ['interpretation', finding.interpretationState],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 @lg:block">
                        <dt className="text-sm text-muted-foreground first-letter:uppercase">{label}</dt> <dd className="font-semibold">{words(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  {original?.laboratoryInterpretation && (
                    <p>
                      Laboratory interpretation: {original.laboratoryInterpretation.phenotype ?? 'No phenotype'}
                      {original.laboratoryInterpretation.activityScore !== null && ` / Activity score ${original.laboratoryInterpretation.activityScore}`}
                    </p>
                  )}
                </div>
                {original?.limitations.map((text, index) => (
                  <p key={index} className="flex items-start gap-2 rounded-lg bg-warning-surface p-3 text-warning">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0">{text}</span>
                  </p>
                ))}
                {reviewable && !original && <p role="alert">This finding could not be matched to the file. Reload and check the source.</p>}
                {original && reviewable && canReview && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label={`Review ${name} against source`}>
                    <Button
                      variant="outline"
                      className="h-auto min-h-control flex-auto whitespace-normal px-3"
                      disabled={busy}
                      aria-label={`${name}: Matches source`}
                      onClick={() => onFinding(finding.findingId, 'accepted-as-evidence')}
                    >
                      Matches source
                    </Button>
                    <Button
                      variant="outline"
                      className="h-auto min-h-control flex-auto whitespace-normal px-3"
                      disabled={busy}
                      aria-label={`${name}: Does not match`}
                      onClick={() => onFinding(finding.findingId, 'rejected')}
                    >
                      Does not match
                    </Button>
                    <Button
                      variant="outline"
                      className="h-auto min-h-control flex-auto whitespace-normal px-3"
                      disabled={busy}
                      aria-label={`${name}: Hold for clarification`}
                      onClick={() => onFinding(finding.findingId, 'held')}
                    >
                      Hold for clarification
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">Matching a source does not approve prescribing or any clinical use. Uncertain findings stay uncertain.</p>
    </div>
  );
}
