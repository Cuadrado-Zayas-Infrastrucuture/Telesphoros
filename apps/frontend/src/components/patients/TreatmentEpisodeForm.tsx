import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  drugPresentation,
  TREATMENT_DISCONTINUATION_REASONS,
  TREATMENT_EPISODE_SOURCES,
  TREATMENT_EPISODE_STATUSES,
  TREATMENT_INDICATION_SYSTEMS,
  TREATMENT_ROUTES,
  treatmentEpisodeInputSchema,
  type PatientMedicationDto,
  type TreatmentEpisodeDto,
  type TreatmentEpisodeInput,
} from '@telesphoros/shared-types';
import { NotSignedInError, SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { Textarea } from '@/components/ui/Textarea';
import { SubmitError } from '@/lib/api';
import { readMedications } from '@/lib/patientMedications';
import {
  announceTreatmentEpisodesChanged,
  DISCONTINUATION_REASON_LABELS,
  EPISODE_SOURCE_LABELS,
  EPISODE_STATUS_LABELS,
  recordTreatmentEpisode,
  ROUTE_LABELS,
} from '@/lib/treatmentEpisodes';

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function TreatmentEpisodeForm({ patientId, initial, onClose, onSaved }: { patientId: string; initial?: TreatmentEpisodeDto; onClose: () => void; onSaved: () => void }) {
  const id = useId();
  const { apiFetch } = useAuth();
  const [medications, setMedications] = useState<PatientMedicationDto[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [medicationId, setMedicationId] = useState(initial?.medicationId ?? '');
  const [status, setStatus] = useState<TreatmentEpisodeInput['status']>(initial?.status ?? 'active');
  const [startedOn, setStartedOn] = useState(initial?.startedOn ?? localDate());
  const [endedOn, setEndedOn] = useState(initial?.endedOn ?? '');
  const [discontinuationReason, setDiscontinuationReason] = useState<NonNullable<TreatmentEpisodeInput['discontinuationReason']> | ''>(initial?.discontinuationReason ?? '');
  const [doseValue, setDoseValue] = useState(initial?.doseValue !== null && initial?.doseValue !== undefined ? String(initial.doseValue) : '');
  const [doseUnitUcum, setDoseUnitUcum] = useState(initial?.doseUnitUcum ?? '');
  const [route, setRoute] = useState<TreatmentEpisodeInput['route']>(initial?.route ?? 'oral');
  const [frequency, setFrequency] = useState(initial?.frequency ?? '');
  const [source, setSource] = useState<TreatmentEpisodeInput['source']>(initial?.source ?? 'clinician-entered');
  const [pgxGuided, setPgxGuided] = useState(initial?.pgxGuided ?? false);
  const [indicationSystem, setIndicationSystem] = useState<NonNullable<TreatmentEpisodeInput['indicationSystem']> | ''>(initial?.indicationSystem ?? '');
  const [indicationCode, setIndicationCode] = useState(initial?.indicationCode ?? '');
  const [indicationDisplay, setIndicationDisplay] = useState(initial?.indicationDisplay ?? '');
  const [note, setNote] = useState(initial && !initial.noteRedacted ? (initial.note ?? '') : '');
  const [showOptional, setShowOptional] = useState(Boolean(initial?.indicationCode || (initial?.note && !initial.noteRedacted)));

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const retry = useRef<{ body: string; id: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readMedications(apiFetch, patientId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setMedications(items);
          setLoadError(false);
          if (!initial && items.length === 1) setMedicationId((current) => current || items[0]!.id);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      });
    return () => controller.abort();
  }, [apiFetch, patientId, attempt, initial]);

  function handleStatusChange(next: TreatmentEpisodeInput['status']) {
    setStatus(next);
    if (next === 'active') {
      setEndedOn('');
      setDiscontinuationReason('');
    } else if (next === 'paused') {
      setDiscontinuationReason('');
    } else if (next === 'completed') {
      if (!endedOn) setEndedOn(localDate());
      if (discontinuationReason && discontinuationReason !== 'completed-course') setDiscontinuationReason('completed-course');
    } else if (next === 'discontinued') {
      if (!endedOn) setEndedOn(localDate());
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    const trimmedDose = doseValue.trim();
    const parsedDose = trimmedDose === '' ? null : Number(trimmedDose);
    if (trimmedDose !== '' && (parsedDose === null || !Number.isFinite(parsedDose) || parsedDose <= 0)) {
      setError('Enter a positive numeric dose.');
      return;
    }
    const trimmedUnit = doseUnitUcum.trim();
    const trimmedFreq = frequency.trim();
    const fields = {
      ...(initial ? { episodeId: initial.episodeId, expectedVersion: initial.version } : {}),
      medicationId,
      evaluationId: initial?.evaluationId ?? null,
      decisionId: initial?.decisionId ?? null,
      status,
      startedOn,
      endedOn: status === 'active' || !endedOn ? null : endedOn,
      discontinuationReason: status === 'active' || status === 'paused' || !discontinuationReason ? null : discontinuationReason,
      doseValue: parsedDose,
      doseUnitUcum: parsedDose !== null || trimmedUnit !== '' ? trimmedUnit || null : null,
      route,
      frequency: trimmedFreq,
      indicationSystem: indicationSystem || null,
      indicationCode: indicationCode.trim() || null,
      indicationDisplay: indicationDisplay.trim() || null,
      pgxGuided,
      source,
      note: note.trim() || null,
    };
    const body = JSON.stringify(fields);
    if (retry.current?.body !== body) retry.current = { body, id: crypto.randomUUID() };
    const checked = treatmentEpisodeInputSchema.safeParse({ ...fields, requestId: retry.current.id });
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Check the treatment episode fields.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await recordTreatmentEpisode(apiFetch, patientId, checked.data);
      announceTreatmentEpisodesChanged();
      onSaved();
    } catch (caught) {
      if (caught instanceof SessionEndedError || caught instanceof NotSignedInError) return;
      setError(caught instanceof SubmitError ? caught.message : 'The treatment episode could not be saved. Your draft is kept.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const title = initial ? 'Update treatment episode' : 'Start treatment episode';
  const showEndedOn = status !== 'active';
  const showReason = status === 'discontinued' || status === 'completed';

  return (
    <form onSubmit={(event) => void save(event)} aria-label={title} className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4">
      <h3 className="font-medium">{title}</h3>
      {initial && <p className="text-sm text-muted-foreground">This adds a new version. Earlier versions stay readable.</p>}
      {loadError ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm">
            Medications could not be loaded for this form.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            Retry medications
          </Button>
        </div>
      ) : medications === null ? (
        <ContentSkeleton label="Loading recorded medications…" variant="list" />
      ) : medications.length === 0 && !initial ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">Record a medication on the Medications tab before starting a treatment episode.</p>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor={`${id}-medication`}>Recorded medication</Label>
              <NativeSelect id={`${id}-medication`} value={medicationId} disabled={busy || Boolean(initial)} required onChange={(event) => setMedicationId(event.target.value)}>
                <option value="">Select medication</option>
                {initial && !medications.some((item) => item.id === initial.medicationId) && (
                  <option value={initial.medicationId}>{drugPresentation({ name: initial.drugName }).displayName}</option>
                )}
                {medications.map((item) => (
                  <option key={item.id} value={item.id}>
                    {drugPresentation({ name: item.name }).displayName} ({item.status})
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-status`}>Status</Label>
              <NativeSelect id={`${id}-status`} value={status} disabled={busy} onChange={(event) => handleStatusChange(event.target.value as TreatmentEpisodeInput['status'])}>
                {TREATMENT_EPISODE_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {EPISODE_STATUS_LABELS[value]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-source`}>Source</Label>
              <NativeSelect id={`${id}-source`} value={source} disabled={busy} onChange={(event) => setSource(event.target.value as TreatmentEpisodeInput['source'])}>
                {TREATMENT_EPISODE_SOURCES.map((value) => (
                  <option key={value} value={value}>
                    {EPISODE_SOURCE_LABELS[value]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-started`}>Started on</Label>
              <Input id={`${id}-started`} type="date" value={startedOn} disabled={busy} required onChange={(event) => setStartedOn(event.target.value)} />
            </div>
            {showEndedOn && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-ended`}>{status === 'paused' ? 'Ended on (optional)' : 'Ended on'}</Label>
                <Input
                  id={`${id}-ended`}
                  type="date"
                  min={startedOn || undefined}
                  value={endedOn}
                  disabled={busy}
                  required={status === 'completed' || status === 'discontinued'}
                  onChange={(event) => setEndedOn(event.target.value)}
                />
              </div>
            )}
            {showReason && (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor={`${id}-reason`}>{status === 'completed' ? 'Discontinuation reason (optional)' : 'Discontinuation reason'}</Label>
                <NativeSelect
                  id={`${id}-reason`}
                  value={discontinuationReason}
                  disabled={busy}
                  required={status === 'discontinued'}
                  onChange={(event) => setDiscontinuationReason(event.target.value as NonNullable<TreatmentEpisodeInput['discontinuationReason']> | '')}
                >
                  <option value="">{status === 'completed' ? 'None' : 'Select reason'}</option>
                  {(status === 'completed' ? (['completed-course'] as const) : TREATMENT_DISCONTINUATION_REASONS).map((value) => (
                    <option key={value} value={value}>
                      {DISCONTINUATION_REASON_LABELS[value]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-dose`}>Dose (optional)</Label>
              <Input id={`${id}-dose`} type="number" step="any" min="0" value={doseValue} disabled={busy} onChange={(event) => setDoseValue(event.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-dose-unit`}>Dose unit (UCUM)</Label>
              <Input
                id={`${id}-dose-unit`}
                value={doseUnitUcum}
                disabled={busy}
                maxLength={32}
                placeholder="mg, mcg, mL"
                onChange={(event) => setDoseUnitUcum(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-route`}>Route</Label>
              <NativeSelect id={`${id}-route`} value={route} disabled={busy} onChange={(event) => setRoute(event.target.value as TreatmentEpisodeInput['route'])}>
                {TREATMENT_ROUTES.map((value) => (
                  <option key={value} value={value}>
                    {ROUTE_LABELS[value]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-frequency`}>Frequency</Label>
              <Input
                id={`${id}-frequency`}
                value={frequency}
                disabled={busy}
                required
                maxLength={64}
                placeholder="e.g. once daily"
                onChange={(event) => setFrequency(event.target.value)}
              />
            </div>
          </div>
          <div className="flex min-h-control items-center gap-2">
            <Checkbox id={`${id}-pgx`} checked={pgxGuided} disabled={busy} onChange={(event) => setPgxGuided(event.target.checked)} />
            <Label htmlFor={`${id}-pgx`}>PGx-guided treatment choice</Label>
          </div>
          <div>
            <Button type="button" size="sm" variant="ghost" className="px-0" aria-expanded={showOptional} onClick={() => setShowOptional((value) => !value)}>
              {showOptional ? 'Hide indication and note' : 'Add indication or note (optional)'}
            </Button>
          </div>
          {showOptional && (
            <div className="flex flex-col gap-3 rounded-md border border-divider bg-surface p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-indication-system`}>Indication system</Label>
                  <NativeSelect
                    id={`${id}-indication-system`}
                    value={indicationSystem}
                    disabled={busy}
                    onChange={(event) => setIndicationSystem(event.target.value as NonNullable<TreatmentEpisodeInput['indicationSystem']> | '')}
                  >
                    <option value="">None</option>
                    {TREATMENT_INDICATION_SYSTEMS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-indication-code`}>Indication code</Label>
                  <Input id={`${id}-indication-code`} value={indicationCode} disabled={busy} maxLength={64} onChange={(event) => setIndicationCode(event.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label htmlFor={`${id}-indication-display`}>Indication display</Label>
                  <Input id={`${id}-indication-display`} value={indicationDisplay} disabled={busy} maxLength={200} onChange={(event) => setIndicationDisplay(event.target.value)} />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-note`}>Clinical note (optional)</Label>
                <Textarea id={`${id}-note`} value={note} disabled={busy} maxLength={1000} rows={2} onChange={(event) => setNote(event.target.value)} />
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? 'Saving…' : initial ? 'Save episode update' : 'Save treatment episode'}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </form>
  );
}
