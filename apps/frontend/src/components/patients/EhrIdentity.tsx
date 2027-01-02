import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CircleCheck, FolderHeart, GitMerge, Hospital, TriangleAlert } from 'lucide-react';
import { onDate, when } from '@/lib/formatWhen';
import { Link } from 'react-router-dom';
import { patientLabelSchema, type PatientDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Input } from '@/components/ui/Input';
import { Checkbox } from '@/components/ui/Checkbox';

import { findIntakeChart, lookupIntake, confirmIntake, sameIdentity, type IntakeMatch, type Intake } from '@/lib/ehrIntake';
import { announcePatientAdded } from '@/lib/workspaceEvents';

export function EhrIdentity({
  source,
  initialCode,
  onConfirmed,
  onReset,
}: {
  source: Intake;
  initialCode: string;
  onConfirmed: (value: { chart: PatientDto; version: number; linkId: string }) => void;
  onReset: () => void;
}) {
  const { apiFetch } = useAuth();
  const { givenName, familyName, dateOfBirth } = source.identity;
  const [label, setLabel] = useState(initialCode);
  const [lookup, setLookup] = useState<'loading' | 'failed' | 'linked' | 'unlinked'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [match, setMatch] = useState<IntakeMatch | null>();
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');

  const heading = useRef<HTMLHeadingElement>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    heading.current?.focus();
    const run = new AbortController();
    controller.current = run;
    void lookupIntake(apiFetch, source, run.signal)
      .then((value) => {
        if (run.signal.aborted) return;
        setLookup(value ? 'linked' : 'unlinked');
        setMatch(value ?? undefined);
      })
      .catch(() => {
        if (!run.signal.aborted) setLookup('failed');
      });
    return () => {
      run.abort();
      controller.current?.abort();
    };
  }, [apiFetch, source, attempt]);
  function recheck() {
    setMatch(undefined);
    setLookup('loading');
    setConfirmed(false);
    setAttempt((n) => n + 1);
  }
  const merged = match?.merged;
  const identities = match ? [match.local, ...(merged ? [merged.local] : [])] : [];
  const conflict = identities.some((local) => !sameIdentity(source, local));
  const locked = busy;
  const differences = [
    identities.some((local) => local.givenName !== givenName) && 'Given name',
    identities.some((local) => local.familyName !== familyName) && 'Family name',
    identities.some((local) => local.dateOfBirth !== dateOfBirth) && 'Birth date',
  ]
    .filter(Boolean)
    .join(', ');
  async function check() {
    const parsed = patientLabelSchema.safeParse(label);
    if (!parsed.success) {
      setError('Enter a synthetic patient code with letters, numbers or hyphens.');
      return;
    }
    controller.current?.abort();
    const run = new AbortController();
    controller.current = run;
    setError('');
    setBusy(true);
    setConfirmed(false);
    try {
      const found = await findIntakeChart(apiFetch, parsed.data, run.signal);
      if (!run.signal.aborted) setMatch(found);
    } catch {
      if (!run.signal.aborted) setError('Could not verify a single current chart. Check the code and demographics, then retry.');
    } finally {
      if (!run.signal.aborted) setBusy(false);
    }
  }
  async function proceed() {
    if (busy || conflict || match === undefined || !confirmed) return;
    setBusy(true);
    setError('');
    const run = new AbortController();
    controller.current = run;
    try {
      const result = await confirmIntake(
        apiFetch,
        source,
        match ? { patientId: match.chart.id, version: match.local.version, replace: merged?.replace } : { label: label.trim() },
        run.signal,
      );
      if (run.signal.aborted) return;
      if (!match) announcePatientAdded(result.chart);
      onConfirmed(result);
    } catch {
      if (!run.signal.aborted) {
        setError('Could not confirm this chart. Check the saved link and verify the identity again.');
        recheck();
      }
    } finally {
      if (!run.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="flex flex-col gap-3 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
          Confirm identity
        </h2>
        <Button variant="ghost" size="sm" disabled={locked} onClick={onReset}>
          Change source
        </Button>
      </div>
      <div className="rounded-xl border border-divider">
        <div className="grid divide-y divide-divider sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <div className="min-w-0 p-3 sm:p-4">
            <p className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <Hospital aria-hidden="true" className="size-4 text-primary" />
              EHR record
            </p>
            <p className="mt-2 text-lg font-semibold">
              {givenName} {familyName}
            </p>
            <p className="text-sm">Born {onDate(dateOfBirth)}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {source.orders.length} medication {source.orders.length === 1 ? 'order' : 'orders'}
            </p>
            <p className="text-sm text-muted-foreground tabular-nums">Exported {when(source.timestamp)}</p>
          </div>
          <div className="flex min-w-0 flex-col gap-2 p-3 sm:p-4">
            <p className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <FolderHeart aria-hidden="true" className="size-4 text-primary" />
              Telesphoros chart
            </p>
            {lookup === 'loading' ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-muted-foreground" role="status">
                  Checking for a saved EHR link…
                </p>
                <div aria-busy="true" className="flex flex-col gap-2">
                  <Skeleton className="h-control w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-12 w-32" />
                </div>
              </div>
            ) : lookup === 'failed' ? (
              <>
                <p role="alert">Unable to verify this EHR link. Import is on hold.</p>
                <Button onClick={recheck}>Retry lookup</Button>
              </>
            ) : match === undefined ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void check();
                }}
                className="flex flex-col gap-2"
              >
                <label htmlFor="local-code" className="text-sm font-semibold">
                  Local patient code
                </label>
                <Input
                  id="local-code"
                  value={label}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={40}
                  placeholder="SYN-004"
                  onChange={(e) => {
                    setLabel(e.target.value);
                    setError('');
                  }}
                />
                <p className="text-sm text-muted-foreground">Use the clinic’s synthetic code. For a new patient, check an unused code.</p>
                <Button type="submit" className="self-start" pending={busy} pendingLabel="Checking…">
                  Check chart
                </Button>
              </form>
            ) : (
              <>
                {match ? (
                  <div>
                    <p className="text-lg font-semibold">
                      <span className={match.local.givenName !== givenName ? 'text-destructive' : undefined}>{match.local.givenName}</span>{' '}
                      <span className={match.local.familyName !== familyName ? 'text-destructive' : undefined}>{match.local.familyName}</span>
                    </p>
                    <p className={match.local.dateOfBirth !== dateOfBirth ? 'text-sm font-semibold text-destructive' : 'text-sm'}>Born {onDate(match.local.dateOfBirth)}</p>
                    <p className="mt-2 text-sm text-muted-foreground">Chart {match.chart.label}</p>
                    {lookup === 'linked' && !merged && <p className="text-sm font-medium text-primary">Saved EHR link</p>}
                  </div>
                ) : (
                  <p className="font-semibold">No exact code match / {label.trim()}</p>
                )}
                {!locked && lookup === 'unlinked' && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="self-start"
                    onClick={() => {
                      setMatch(undefined);
                      setError('');
                      setConfirmed(false);
                    }}
                  >
                    Check another code
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
        {conflict ? (
          <div role="alert" className="flex gap-2 rounded-b-xl bg-destructive-surface p-3 text-sm text-destructive">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div>
              <strong>Identity conflict. Import on hold.</strong>
              <p>{differences} — verify the differing fields before continuing. No medication was added.</p>
            </div>
          </div>
        ) : (
          match && (
            <div className="patient-reveal flex gap-2 rounded-b-xl bg-success-surface px-4 py-3 text-sm text-success">
              <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <p>
                <strong>Name and birth date agree.</strong> Existing demographics will stay unchanged.
              </p>
            </div>
          )
        )}
      </div>
      {merged && match && (
        <div className="flex flex-col gap-1 rounded-xl border border-divider bg-surface p-3 text-sm sm:px-4">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <GitMerge aria-hidden="true" className="size-4 text-primary" />
            {merged.label} was merged into {match.chart.label}.
          </p>
          <p>
            Original chart{' '}
            <strong>
              {merged.local.givenName} {merged.local.familyName}
            </strong>
            , born {onDate(merged.local.dateOfBirth)}
          </p>
          {!conflict && (
            <p className="text-muted-foreground">
              Future imports go to <strong>{match.chart.label}</strong>. Earlier medications stay on <strong>{merged.label}</strong>, even if the merge is undone.
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!conflict && match !== undefined && (
        <>
          {!match && (
            <p className="text-sm">
              Only the code was searched.{' '}
              <Link to="/patients" className="underline">
                Check the roster
              </Link>{' '}
              before creating a chart. Only name and birth date carry over.
            </p>
          )}
          {lookup === 'unlinked' && <p className="text-sm">Confirming saves a link to this EHR record for future imports.</p>}
          <label
            htmlFor="confirm-identity"
            className="review-choice flex min-h-control cursor-pointer items-center gap-3 rounded-lg border border-border p-3 text-sm font-medium has-checked:border-primary has-checked:bg-muted"
          >
            <Checkbox id="confirm-identity" checked={confirmed} disabled={busy} onChange={(e) => setConfirmed(e.target.checked)} />
            {merged
              ? 'I verified both charts and want to replace the saved EHR link.'
              : match
                ? 'I verified that both records belong to the same patient.'
                : 'I verified that this patient needs a new chart.'}
          </label>
          <Button className="h-auto min-h-control w-full py-2 whitespace-normal" disabled={!confirmed} pending={busy} pendingLabel="Verifying…" onClick={() => void proceed()}>
            {merged ? 'Replace link and review medications' : match ? 'Review medications' : 'Create chart and continue'}
            <ArrowRight aria-hidden="true" className="hidden size-4 shrink-0 sm:block" />
          </Button>
        </>
      )}
    </section>
  );
}
