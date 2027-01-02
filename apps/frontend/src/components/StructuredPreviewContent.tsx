import { ChevronDown, FileSearch, UserRound, FileText } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  LINK_REJECT_BASIS_CODES,
  LINK_VERIFY_BASIS_CODES,
  patientLinkDecisionDtoSchema,
  structuredPreviewSchema,
  type StructuredPreview,
  type StructuredPatientLink,
} from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { Button } from '@/components/ui/Button';
import { LaboratorySource } from './LaboratorySource';
import { StructuredRevisionRecord } from './StructuredRevisionRecord';

export function StructuredPreviewContent({ reportId, patientId, sha256 }: { reportId: string; patientId: string; sha256?: string | null }) {
  const { apiFetch, roles } = useAuth();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<StructuredPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [decision, setDecision] = useState<'verified' | 'rejected'>('verified');
  const [basis, setBasis] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState(false);
  const current = useRef<AbortController | null>(null);
  const formId = useId();
  const guide = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && preview && !busy) {
      guide.current?.focus({ preventScroll: true });
      guide.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    }
  }, [open, preview, busy]);
  useEffect(() => () => current.current?.abort(), []);
  if (!roles.some((r) => r === 'clinician' || r === 'reviewer')) return null;
  const path = `/api/v1/reports/${reportId}/structured-preview`;
  async function requestPreview(signal: AbortSignal) {
    const response = await apiFetch(path, { signal });
    if (!response.ok)
      throw new Error(response.status === 422 ? 'This file is not a supported synthetic package.' : 'The stored findings could not be verified. Retry to read the current file.');
    const value = structuredPreviewSchema.parse(await response.json());
    if (
      value.patientId !== patientId ||
      !sha256 ||
      value.source.sha256 !== sha256 ||
      value.reportId !== reportId ||
      value.patientLink.reportId !== reportId ||
      value.patientLink.patientId !== value.patientId
    )
      throw new Error('The report response did not match. Retry to read the current file.');
    return value;
  }
  async function load() {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError('');
    setPreview(null);
    setConfirmed(false);
    setSaved(false);
    setBasis('');
    try {
      const value = await requestPreview(controller.signal);
      if (!controller.signal.aborted) setPreview(value);
    } catch {
      if (!controller.signal.aborted) setError('Findings unavailable. Check that this is a supported synthetic package, then retry.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function save() {
    if (!preview || !confirmed || !basis || busy || !preview.canReview || !roles.includes('reviewer')) return;
    const controller = new AbortController();
    current.current?.abort();
    current.current = controller;
    const body = {
      patientId: preview.patientId,
      ...preview.source,
      sourcePatientReference: preview.laboratoryReport.patientId,
      decision,
      basisCode: basis,
    } as StructuredPatientLink;
    setBusy(true);
    setError('');
    setSaved(false);
    setConfirmed(false);
    try {
      const response = await apiFetch(`${path}/patient-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Decision not confirmed.');
      patientLinkDecisionDtoSchema.parse(await response.json());
      const value = await requestPreview(controller.signal);
      if (!controller.signal.aborted) {
        setPreview(value);
        setSaved(true);
        setBasis('');
      }
    } catch {
      if (!controller.signal.aborted) {
        setPreview(null);
        setError('The decision could not be confirmed. Reload the current review before trying again; a completed decision may already be recorded.');
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const lab = preview?.laboratoryReport;
  const canReviewLink = preview?.canReview && roles.includes('reviewer');
  const compactLink = canReviewLink && preview?.patientLink.state === 'verified' && !preview.patientLink.staleDecision;
  const reason = preview?.patientLink.decision;
  const latestReason = reason && <p className="pb-2 text-sm text-muted-foreground">Latest reason: {words(reason.basisCode ?? reason.method)}</p>;
  const patientMatch = preview && (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
      <span className="font-semibold">{compactLink ? preview.patientLabel : 'Patient match'}</span>
      <strong className={preview.patientLink.state === 'verified' && !preview.patientLink.staleDecision ? 'text-success' : 'text-warning'}>{preview.patientLink.state}</strong>
    </span>
  );
  const references = preview && lab && (
    <dl className={compactLink ? 'py-1' : 'grid grid-cols-2 gap-x-3 py-1'}>
      {!compactLink && (
        <div className="min-w-0">
          <dt className="flex items-center gap-1 text-muted-foreground">
            <UserRound aria-hidden="true" className="size-4 shrink-0" />
            Selected patient
          </dt>
          <dd className="wrap-anywhere font-semibold">{preview.patientLabel}</dd>
        </div>
      )}
      <div className={compactLink ? 'flex flex-wrap items-center gap-x-2' : 'min-w-0'}>
        <dt className="flex items-center gap-1 text-muted-foreground">
          <FileText aria-hidden="true" className="size-4 shrink-0" />
          Patient reference on file
        </dt>
        <dd className="wrap-anywhere font-semibold">{lab.patientId}</dd>
      </div>
    </dl>
  );
  const reasons = decision === 'verified' ? LINK_VERIFY_BASIS_CODES : LINK_REJECT_BASIS_CODES;
  return (
    <section className="min-w-0 border-t border-divider pt-2 wrap-anywhere" aria-label="Structured report inspection">
      <Button
        variant={open ? 'ghost' : 'default'}
        className="h-auto min-h-control w-full justify-start whitespace-normal px-3"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open && !busy) void load();
        }}
      >
        <FileSearch aria-hidden="true" className="size-5" />
        {open ? 'Hide structured findings' : 'Show structured findings'}
        <ChevronDown aria-hidden="true" className={`ml-auto size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </Button>
      {open && (
        <div ref={guide} tabIndex={-1} className="mt-2 space-y-2 text-sm focus:outline-none" aria-busy={busy}>
          <p className="text-sm text-muted-foreground">Synthetic evidence only. Clinical use is not approved.</p>
          {busy && <p role="status">{preview ? 'Recording and checking the decision…' : 'Reading the pinned file…'}</p>}
          {busy && !preview && <ContentSkeleton label="" variant="compact" />}
          {error && (
            <>
              <p className="rounded-lg bg-destructive-surface p-3 text-destructive" role="alert">
                {error}
              </p>
              <Button variant="outline" disabled={busy} onClick={() => void load()}>
                Reload findings
              </Button>
            </>
          )}
          {!busy && preview && lab && (
            <StructuredRevisionRecord
              key={`${preview.source.sha256}:${preview.source.objectVersion}:${preview.patientLink.decision?.id ?? 'unreviewed'}`}
              preview={preview}
              patientPanel={
                <div className="space-y-1">
                  {!compactLink && <h3 className="text-base">{patientMatch}</h3>}
                  {preview.patientLink.staleDecision && <p className="text-warning">The earlier decision is stale. Recheck the patient reference.</p>}
                  {!compactLink && references}
                  {!canReviewLink && latestReason}
                  {saved && <p role="status">Patient-link decision recorded. Findings remain source evidence only.</p>}
                  {canReviewLink ? (
                    <details className="group" key={preview.patientLink.decision?.id ?? 'unreviewed'}>
                      <summary className="flex min-h-control cursor-pointer flex-wrap items-center justify-between gap-1 text-sm">
                        {compactLink && patientMatch}
                        <span className="flex items-center gap-1 font-medium text-primary">
                          Review patient link
                          <ChevronDown className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                        </span>
                      </summary>
                      {compactLink && references}
                      {latestReason}
                      <form
                        className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-x-4"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void save();
                        }}
                      >
                        <label className="block" htmlFor={`${formId}-decision`}>
                          Patient-link decision
                        </label>
                        <select
                          id={`${formId}-decision`}
                          className="min-h-control w-full min-w-0 rounded-md border border-border bg-panel px-3"
                          value={decision}
                          disabled={busy}
                          onChange={(event) => {
                            setDecision(event.target.value as 'verified' | 'rejected');
                            setBasis('');
                            setConfirmed(false);
                            setSaved(false);
                          }}
                        >
                          <option value="verified">Confirm patient match</option>
                          <option value="rejected">Reject patient match</option>
                        </select>
                        <label className="block sm:col-start-2 sm:row-start-1" htmlFor={`${formId}-reason`}>
                          Reason for decision
                        </label>
                        <select
                          id={`${formId}-reason`}
                          className="min-h-control w-full min-w-0 rounded-md border border-border bg-panel px-3"
                          value={basis}
                          disabled={busy}
                          required
                          onChange={(event) => {
                            setBasis(event.target.value);
                            setConfirmed(false);
                          }}
                        >
                          <option value="">Select a reason</option>
                          {reasons.map((code) => (
                            <option key={code} value={code}>
                              {words(code)}
                            </option>
                          ))}
                        </select>
                        <label className="review-choice flex min-h-control cursor-pointer items-center gap-3 rounded-md py-1 has-checked:bg-muted sm:col-span-2">
                          <input className="size-5 shrink-0" type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />
                          <span>I checked the file’s patient reference against the selected patient and confirm this decision.</span>
                        </label>
                        <Button type="submit" className="h-auto min-h-control whitespace-normal sm:col-span-2 sm:justify-self-start" disabled={busy || !confirmed || !basis}>
                          Record patient-link decision
                        </Button>
                      </form>
                    </details>
                  ) : (
                    preview.patientLink.state !== 'verified' && (
                      <p className="text-muted-foreground">An independent reviewer must verify the patient. The person who registered or uploaded the file cannot verify it.</p>
                    )
                  )}
                </div>
              }
              sourcePanel={<LaboratorySource preview={preview} />}
            />
          )}
        </div>
      )}
    </section>
  );
}
function words(value: string) {
  return value.replaceAll('-', ' ');
}
