import { useEffect, useId, useState } from 'react';
import {
  LINK_REJECT_BASIS_CODES,
  LINK_VERIFY_BASIS_CODES,
  type PatientLinkDecisionDto,
  type ReviewQueuePatientLinkRow,
  type StructuredPatientLink,
  type StructuredPreview,
} from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { decidePatientLink, readStructuredPreview } from '@/lib/reviewQueue';
import { REVIEW_WORDS } from '@/lib/words/review';
import { useWords } from '@/lib/words/screens';

/**
 * One patient-link row opened in place: the stored file's evidence (the selected patient, the patient reference on the file, the link state and
 * the fingerprint the decision rests on) and the decision controls. After a decision the detail shows what the decision record carries — the
 * decision, its method and reason, when it was recorded and the fingerprint — and the queue behind it re-reads, so the row leaves.
 */
export function ReviewPatientLinkDetail({ row }: { row: ReviewQueuePatientLinkRow }) {
  const { apiFetch } = useAuth();
  const words = useWords(REVIEW_WORDS);
  const formId = useId();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: number; preview: StructuredPreview | null; failed: boolean } | null>(null);
  const [decision, setDecision] = useState<'verified' | 'rejected'>('verified');
  const [basis, setBasis] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<PatientLinkDecisionDto | null>(null);
  const [saveError, setSaveError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    readStructuredPreview(apiFetch, row.reportId, controller.signal).then(
      (preview) => {
        if (!controller.signal.aborted) setResult({ key: attempt, preview, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ key: attempt, preview: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, row.reportId, attempt]);
  const current = result?.key === attempt ? result : null;
  const preview = current?.preview ?? null;
  const failed = current?.failed ?? false;
  const canDecide = row.canDecide && (preview?.canReview ?? true);
  const basisLabels: Record<string, string> = {
    'no-identifier-on-report': words.basisNoIdentifier,
    'identifier-not-registered': words.basisNotRegistered,
    'documented-clinic-procedure': words.basisDocumented,
    'different-person': words.basisDifferentPerson,
    'identifier-conflict': words.basisIdentifierConflict,
    'cannot-establish': words.basisCannotEstablish,
  };
  const reasons = decision === 'verified' ? LINK_VERIFY_BASIS_CODES : LINK_REJECT_BASIS_CODES;
  async function save() {
    if (!preview || !confirmed || !basis || busy || !canDecide) return;
    const body = {
      patientId: preview.patientId,
      sha256: preview.source.sha256,
      objectVersion: preview.source.objectVersion,
      sourcePatientReference: preview.laboratoryReport.patientId,
      decision,
      basisCode: basis,
    } as StructuredPatientLink;
    setBusy(true);
    setSaveError('');
    try {
      setSaved(await decidePatientLink(apiFetch, row.reportId, body));
      setConfirmed(false);
    } catch {
      setSaveError(words.decisionFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="w-full space-y-3 border-t border-divider pt-3 text-sm">
      {failed ? (
        <>
          <p role="alert">{words.previewFailed}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setResult(null);
              setAttempt((value) => value + 1);
            }}
          >
            {words.previewRetry}
          </Button>
        </>
      ) : !preview ? (
        <ContentSkeleton label={words.previewLoading} variant="list" />
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{words.selectedPatient}</dt>
              <dd className="break-words">{preview.patientLabel}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{words.patientReference}</dt>
              <dd className="break-words">{preview.laboratoryReport.patientId}</dd>
            </div>
          </dl>
          <p>
            {words.linkStateLabel}:{' '}
            <strong>{preview.patientLink.state === 'verified' ? words.linkVerified : preview.patientLink.state === 'rejected' ? words.linkRejected : words.linkUnverified}</strong>
            {preview.patientLink.staleDecision ? ` — ${words.staleDecision}` : ''}
          </p>
          <p className="break-words">
            {preview.laboratoryReport.laboratoryId} · {preview.laboratoryReport.accession} · Revision {preview.laboratoryReport.revision} ({preview.laboratoryReport.status})
          </p>
          <p className="break-all text-xs">{words.fingerprint(preview.source.sha256, preview.source.objectVersion)}</p>
          {saved ? (
            <>
              <p role="status">{words.decisionRecorded}</p>
              <p>
                {saved.decision === 'verified' ? words.linkVerified : words.linkRejected} ·{' '}
                {saved.method === 'identifier-match' ? words.methodIdentifierMatch : words.methodPersonConfirmed}
                {saved.basisCode ? ` · ${basisLabels[saved.basisCode] ?? saved.basisCode}` : ''}
              </p>
              <p className="text-xs text-muted-foreground">{words.decidedOn(new Date(saved.createdAt).toLocaleString())}</p>
              <p className="break-all text-xs">{words.fingerprint(preview.source.sha256, preview.source.objectVersion)}</p>
            </>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <label className="block" htmlFor={`${formId}-decision`}>
                {words.decisionLabel}
              </label>
              <select
                id={`${formId}-decision`}
                className="min-h-control w-full rounded-md border border-border bg-background px-3"
                value={decision}
                disabled={busy}
                onChange={(event) => {
                  setDecision(event.target.value as 'verified' | 'rejected');
                  setBasis('');
                  setConfirmed(false);
                }}
              >
                <option value="verified">{words.decisionVerified}</option>
                <option value="rejected">{words.decisionRejected}</option>
              </select>
              <label className="block" htmlFor={`${formId}-reason`}>
                {words.reasonLabel}
              </label>
              <select
                id={`${formId}-reason`}
                className="min-h-control w-full rounded-md border border-border bg-background px-3"
                value={basis}
                disabled={busy}
                required
                onChange={(event) => {
                  setBasis(event.target.value);
                  setConfirmed(false);
                }}
              >
                <option value="">{words.reasonSelect}</option>
                {reasons.map((code) => (
                  <option key={code} value={code}>
                    {basisLabels[code] ?? code}
                  </option>
                ))}
              </select>
              <label className="flex min-h-control cursor-pointer items-center gap-3">
                <input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />
                <span>{words.confirmLink}</span>
              </label>
              {!canDecide && <p>{words.cannotDecideOwn}</p>}
              {saveError && <p role="alert">{saveError}</p>}
              <Button type="submit" className="h-auto min-h-control whitespace-normal" disabled={busy || !confirmed || !basis || !canDecide}>
                {busy ? words.recordingDecision : words.recordDecision}
              </Button>
            </form>
          )}
          {/* Closing is the row's own toggle above: it re-reads the section, so the decided row has left by the time the list shows again. */}
        </>
      )}
    </div>
  );
}
