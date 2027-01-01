import { Check } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { structuredRecordStateSchema, type StructuredPreview, type StructuredRecordState } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { StructuredAssessment } from './StructuredAssessment';
import { StructuredFindingsReview, type FindingChoice, type SourceChoice } from './StructuredFindingsReview';

const labels = {
  'not-recorded': 'Findings not saved for review',
  'candidate-for-review': 'Saved · ready for findings review',
  superseded: 'Saved · a newer revision is available',
  held: 'Saved · reconciliation needed',
};
const reasons: Record<string, string> = {
  'source-or-review-changed': 'A stored source or patient-link decision changed. Recheck the source history.',
  'duplicate-revision-content': 'Different files claim the same laboratory revision.',
  'revision-gap': 'A preceding revision is missing.',
  'predecessor-mismatch': 'The declared preceding report does not match the history.',
  'latest-status-ineligible': 'The latest laboratory report is not eligible for review.',
  'report-id-reused': 'A laboratory report identifier was reused.',
  'accession-reused': 'An accession was reused across report series.',
  'source-patient-mismatch': 'Patient references differ within the series.',
  'accession-mismatch': 'Accessions differ within the series.',
  'specimen-mismatch': 'Specimen details differ within the series.',
  'issue-time-reversal': 'Revision dates are out of order.',
  'terminal-revision-has-successor': 'A cancelled or erroneous report has a successor.',
};

type Write = { path: 'record' | 'review' | 'source-resolution'; body: object };
const findingDecisions = {
  'accepted-as-evidence': { reasonCode: 'matches-source' },
  rejected: { reasonCode: 'does-not-match-source' },
  held: { reasonCode: 'needs-clarification' },
} as const;

/** Remounted for a new source or patient-link decision; mutation uncertainty always requires a fresh read. */
export function StructuredRevisionRecord({ preview, patientPanel, sourcePanel }: { preview: StructuredPreview; patientPanel?: ReactNode; sourcePanel?: ReactNode }) {
  const { apiFetch, roles } = useAuth();
  const [state, setState] = useState<StructuredRecordState | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const reviewFocus = useRef<HTMLHeadingElement>(null);
  const afterRequest = useRef(false);
  const [savedHere, setSavedHere] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const fetchRecord = useCallback(
    async (controller: AbortController, write: Write | null) => {
      const response = await apiFetch(`/api/v1/reports/${preview.reportId}/structured-preview/${write?.path ?? 'record'}`, {
        signal: controller.signal,
        ...(write ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(write.body) } : {}),
      });
      if (!response.ok) throw Object.assign(new Error('Unavailable'), { status: response.status });
      const value = structuredRecordStateSchema.parse(await response.json());
      if (value.reportId !== preview.reportId || value.patientId !== preview.patientId || (value.record && value.record.reportId !== preview.reportId))
        throw new Error('Mismatched response');
      return value;
    },
    [apiFetch, preview],
  );
  const receive = useCallback(
    (controller: AbortController, write: Write | null) => {
      void fetchRecord(controller, write)
        .then(
          (value) => {
            if (!controller.signal.aborted) {
              if (write?.path === 'record') setSavedHere(true);
              setState(value);
            }
          },
          (failure: unknown) => {
            // A refusal is a definite answer (nothing was recorded); a lost reply is not, so only that one asks the person to check first.
            const refused = write && write.path !== 'record' && [403, 409].includes((failure as { status?: number })?.status ?? 0);
            if (!controller.signal.aborted)
              setError(
                refused
                  ? 'This decision was refused. A reviewer who did not upload or save this evidence must record it, and the evidence must be unchanged. Reload saved findings.'
                  : write?.path === 'record'
                    ? 'Save could not be confirmed. Reload saved findings before trying again; the save may already have completed.'
                    : write
                      ? 'The decision could not be confirmed. Reload saved findings before trying again; it may already have been recorded.'
                      : 'Saved findings are unavailable. Reload to check the current source and review.',
              );
          },
        )
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    },
    [fetchRecord],
  );
  function request(write: Write | null) {
    afterRequest.current = true;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    setState(null);
    receive(controller, write);
  }
  const binding = {
    patientId: preview.patientId,
    sha256: preview.source.sha256,
    objectVersion: preview.source.objectVersion,
    patientLinkDecisionId: preview.patientLink.decision?.id,
  };
  function saveFindings() {
    request({
      path: 'record',
      body: {
        patientId: preview.patientId,
        ...preview.source,
        sourcePatientReference: preview.laboratoryReport.patientId,
        patientLinkDecisionId: preview.patientLink.decision?.id,
      },
    });
  }
  // A new request id per click is safe: the server answers a repeated decision with the same newest record, and a lost reply requires a fresh read.
  function decide(findingId: string, decision: FindingChoice) {
    if (!state?.record) return;
    request({ path: 'review', body: { requestId: crypto.randomUUID(), revisionId: state.record.id, ...binding, findingId, decision, ...findingDecisions[decision] } });
  }
  function resolve(choice: SourceChoice) {
    const conflict = state?.conflict;
    if (!conflict) return;
    const reasons = { 'use-revision': 'verified-against-laboratory', 'none-usable': 'cannot-establish', 'keep-held': 'awaiting-laboratory' } as const;
    request({
      path: 'source-resolution',
      body: {
        requestId: crypto.randomUUID(),
        patientId: preview.patientId,
        laboratoryId: conflict.laboratoryId,
        seriesId: conflict.seriesId,
        revision: conflict.revision,
        revisionIds: conflict.revisionIds,
        outcome: choice.outcome,
        ...(choice.outcome === 'use-revision' ? { chosenRevisionId: choice.revisionId } : {}),
        reasonCode: reasons[choice.outcome],
      },
    });
  }
  useEffect(() => {
    const controller = new AbortController();
    pending.current = controller;
    receive(controller, null);
    return () => pending.current?.abort();
  }, [receive]);
  useEffect(() => {
    if (busy || !afterRequest.current) return;
    afterRequest.current = false;
    // Wait for the server's review state. Focus a heading, never the next decision button.
    reviewFocus.current?.focus();
  }, [busy]);
  const verified = preview.patientLink.state === 'verified' && !preview.patientLink.staleDecision;
  const candidate = verified && state?.state === 'candidate-for-review' && state.record?.currentBinding;
  const step = !verified ? 0 : !candidate ? 1 : 2;
  return (
    <section aria-label="Saved findings" aria-busy={busy} className="space-y-3">
      <ol aria-label="PGx review progress" className="grid grid-cols-3 gap-2 bg-panel pt-2">
        {['Patient', 'Source', 'Findings'].map((name, index) => (
          <li
            key={name}
            aria-current={index === step ? 'step' : undefined}
            className={`flex items-center gap-1.5 border-b-2 pb-2 ${index === step ? 'border-signal font-semibold' : 'border-divider text-muted-foreground'}`}
          >
            <span
              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${index < step ? 'bg-success-surface text-success' : index === step ? 'bg-foreground text-panel' : 'bg-surface'}`}
            >
              {index < step ? (
                <>
                  <Check className="size-4" aria-hidden="true" />
                  <span className="sr-only">Complete</span>
                </>
              ) : (
                index + 1
              )}
            </span>
            {name}
          </li>
        ))}
      </ol>
      {patientPanel}
      {busy && <p>Checking saved findings…</p>}
      {error && (
        <p ref={reviewFocus} role="alert" tabIndex={-1}>
          {error}
        </p>
      )}
      {state && (
        <>
          <p
            className={
              state.state === 'held' || state.state === 'superseded'
                ? 'rounded-md bg-warning-surface p-3 font-medium text-warning'
                : state.state === 'candidate-for-review'
                  ? 'text-sm text-muted-foreground'
                  : 'font-medium'
            }
          >
            {labels[state.state]}
          </p>
          {state.reasons.length > 0 && (
            <ul className="space-y-1 text-warning">
              {state.reasons.map((reason) => (
                <li key={reason}>{reasons[reason] ?? 'Source history requires reconciliation.'}</li>
              ))}
            </ul>
          )}
          {state.state === 'not-recorded' &&
            (verified ? (
              <Button className="h-auto min-h-control whitespace-normal" disabled={busy} onClick={saveFindings}>
                Save findings for review
              </Button>
            ) : (
              (!patientPanel || preview.canReview) && <p>Verify the patient link before saving findings for review.</p>
            ))}
          <StructuredFindingsReview
            reviewFocus={reviewFocus}
            state={state}
            source={preview.laboratoryReport}
            canReview={verified && preview.canReview && !savedHere && Boolean(state.record?.currentBinding) && roles.includes('reviewer')}
            busy={busy}
            thisReportId={preview.reportId}
            onFinding={decide}
            onSources={resolve}
          />
          {import.meta.env.VITE_SYNTHETIC_ASSESSMENT === 'true' && verified && state.record?.currentBinding && (
            <StructuredAssessment key={`${state.record.id}:${state.review.findings.map((f) => f.decision).join()}`} preview={preview} state={state} />
          )}
          {state.history.length > 0 && (
            <details>
              <summary className="min-h-control cursor-pointer py-3 font-semibold">Saved source history ({state.history.length})</summary>
              <ul aria-label="Saved source history" className="divide-y divide-divider">
                {state.history.map((item) => (
                  <li key={item.id} className="space-y-1 break-words py-2">
                    <p>
                      {item.laboratoryId} · {item.laboratoryReportId} / Revision {item.revision} ({item.status})
                    </p>
                    <p className="text-muted-foreground">
                      {item.findingIds.length} findings / {new Date(item.createdAt).toLocaleString()}
                      {item.reportId === preview.reportId ? ' / This upload' : ''}
                      {!item.currentBinding ? ' / Source or review changed' : ''}
                      {item.selection === 'selected' ? ' / Selected after source decision' : ''}
                      {item.selection === 'not-selected' ? ' / Not selected (kept in history)' : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {candidate && sourcePanel ? (
        <details>
          <summary className="min-h-control cursor-pointer py-3 font-semibold">Full laboratory report</summary>
          {sourcePanel}
        </details>
      ) : (
        sourcePanel
      )}
      {!busy && (
        <Button variant="outline" onClick={() => request(null)}>
          Reload saved findings
        </Button>
      )}
    </section>
  );
}
