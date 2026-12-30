import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { patientLabelSchema, type PatientDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Checkbox } from '@/components/ui/Checkbox';
import { useAddPatient } from '@/hooks/useAddPatient';
import { findIntakeChart, readIdentity, sameIdentity, type Intake } from '@/lib/ehrIntake';
import { announcePatientAdded } from '@/lib/workspaceEvents';

type Match = Awaited<ReturnType<typeof findIntakeChart>>;
export function EhrIdentity({
  source,
  initialCode,
  onConfirmed,
  onReset,
}: {
  source: Intake;
  initialCode: string;
  onConfirmed: (value: { chart: PatientDto; version: number }) => void;
  onReset: () => void;
}) {
  const { apiFetch } = useAuth();
  const { givenName, familyName, dateOfBirth } = source.identity;
  const form = useAddPatient(announcePatientAdded, { label: initialCode, draft: { givenName, familyName, dateOfBirth, sex: '', ethnicity: [] } });
  const [match, setMatch] = useState<Match>();
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<PatientDto | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    heading.current?.focus();
    return () => controller.current?.abort();
  }, []);
  const conflict = !!match && !sameIdentity(source, match.local);
  const locked = busy || form.busy || !!form.pending || !!created;
  async function check() {
    const parsed = patientLabelSchema.safeParse(form.label);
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
      let chart = match?.chart ?? created;
      if (!chart) {
        const outcome = await form.submit();
        if (!outcome || run.signal.aborted) return;
        chart = outcome.patient;
        setCreated(chart);
      }
      const local = await readIdentity(apiFetch, chart, run.signal);
      if (run.signal.aborted) return;
      if (!sameIdentity(source, local) || (match && match.local.version !== local.version)) {
        setConfirmed(false);
        setMatch({ chart, local });
        setError('The chart changed. Check the identity again.');
        return;
      }
      onConfirmed({ chart, version: local.version });
    } catch {
      if (!run.signal.aborted) setError('Unable to verify the saved identity. Retry before adding medications.');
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
          {match === undefined ? (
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
                value={form.label}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
                maxLength={40}
                placeholder="SYN-004"
                onChange={(e) => {
                  form.setLabel(e.target.value);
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
                    {match.local.givenName} {match.local.familyName}
                  </p>
                  <p className="text-sm">Born {match.local.dateOfBirth}</p>
                  <p className="mt-2 text-sm">{match.chart.label}</p>
                </div>
              ) : (
                <p className="font-semibold">
                  {created || form.pending ? 'Chart created' : 'No exact code match'} / {created?.label ?? form.label.trim()}
                </p>
              )}
              {!locked && (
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
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {(form.problem || form.labelError) && (
        <p role="alert" className="text-sm text-destructive">
          {form.problem ?? form.labelError}
        </p>
      )}
      {conflict ? (
        <div role="alert" className="rounded-lg bg-warning-surface p-4">
          <strong>Identity conflict. Import on hold.</strong>
          <p className="text-sm">
            <span className="font-medium">
              {[
                match.local.givenName !== givenName ? 'Given name' : null,
                match.local.familyName !== familyName ? 'Family name' : null,
                match.local.dateOfBirth !== dateOfBirth ? 'Birth date' : null,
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
            <label htmlFor="confirm-identity" className="flex min-h-control cursor-pointer items-center gap-3 text-sm font-medium">
              <Checkbox id="confirm-identity" checked={confirmed} disabled={busy} onChange={(e) => setConfirmed(e.target.checked)} />
              {match ? 'I verified that both records belong to the same patient.' : 'I verified that this patient needs a new chart.'}
            </label>
            <Button className="self-start whitespace-normal" disabled={!confirmed} pending={busy} pendingLabel="Verifying…" onClick={() => void proceed()}>
              {match || created ? 'Review medications' : form.pending ? 'Retry demographics' : 'Create chart and continue'}
            </Button>
          </>
        )
      )}
    </section>
  );
}
