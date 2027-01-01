import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { patientLabelSchema, type PatientDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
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
    <section className="flex flex-col gap-4 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
          Confirm identity
        </h2>
        <Button variant="ghost" size="sm" disabled={locked} onClick={onReset}>
          Change source
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-divider bg-panel p-4">
          <p className="text-sm font-medium text-muted-foreground">EHR record</p>
          <p className="mt-2 text-lg font-semibold">
            {givenName} {familyName}
          </p>
          <p className="text-sm">Born {dateOfBirth}</p>
          <p className="mt-3 text-sm text-muted-foreground">{source.orders.length} medication orders</p>
          <p className="text-sm text-muted-foreground">Exported {new Date(source.timestamp).toLocaleString()}</p>
        </div>
        <div className="flex flex-col gap-2 rounded-lg border border-divider bg-panel p-4">
          <p className="text-sm font-medium text-muted-foreground">Telesphoros chart</p>
          {lookup === 'loading' ? (
            <p role="status">Checking for a saved EHR link…</p>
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
                  {lookup === 'linked' && !merged && <p className="text-sm font-medium text-primary">Saved EHR link</p>}
                  <p className="text-lg font-semibold">
                    {match.local.givenName} {match.local.familyName}
                  </p>
                  <p className="text-sm">Born {match.local.dateOfBirth}</p>
                  <p className="mt-2 text-sm">{match.chart.label}</p>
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
      {merged && match && (
        <div className="rounded-lg border border-divider bg-panel p-4 text-sm">
          <p className="font-semibold">
            {merged.label} was merged into {match.chart.label}.
          </p>
          <p>
            Original chart {merged.label} / {merged.local.givenName} {merged.local.familyName} / Born {merged.local.dateOfBirth}
          </p>
          {!conflict && (
            <p className="mt-2">
              Replacing the saved EHR link sends future imports to {match.chart.label}. Earlier medications stay on {merged.label}, even if the merge is undone.
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {conflict ? (
        <div role="alert" className="rounded-lg bg-warning-surface p-4">
          <strong>Identity conflict. Import on hold.</strong>
          <p className="text-sm">
            <span className="font-medium">
              {[
                identities.some((local) => local.givenName !== givenName) ? 'Given name' : null,
                identities.some((local) => local.familyName !== familyName) ? 'Family name' : null,
                identities.some((local) => local.dateOfBirth !== dateOfBirth) ? 'Birth date' : null,
              ]
                .filter(Boolean)
                .join(', ')}
            </span>{' '}
            — verify the differing fields before continuing. No medication was added.
          </p>
        </div>
      ) : (
        match !== undefined && (
          <>
            {match ? (
              <p className="text-sm font-medium">Name and birth date agree. Existing demographics will stay unchanged.</p>
            ) : (
              <p className="text-sm">
                Only the code was searched.{' '}
                <Link to="/patients" className="underline">
                  Check the roster
                </Link>{' '}
                before creating a chart. Only name and birth date carry over.
              </p>
            )}
            {lookup === 'unlinked' && <p className="text-sm">Confirming saves a link to this EHR record for future imports.</p>}
            <label htmlFor="confirm-identity" className="flex min-h-control cursor-pointer items-center gap-3 text-sm font-medium">
              <Checkbox id="confirm-identity" checked={confirmed} disabled={busy} onChange={(e) => setConfirmed(e.target.checked)} />
              {merged
                ? 'I verified both charts and want to replace the saved EHR link.'
                : match
                  ? 'I verified that both records belong to the same patient.'
                  : 'I verified that this patient needs a new chart.'}
            </label>
            <Button className="self-start whitespace-normal" disabled={!confirmed} pending={busy} pendingLabel="Verifying…" onClick={() => void proceed()}>
              {merged ? 'Replace link and review medications' : match ? 'Review medications' : 'Create chart and continue'}
            </Button>
          </>
        )
      )}
    </section>
  );
}
