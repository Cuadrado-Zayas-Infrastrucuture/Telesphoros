import { useId, useRef, useState, type FormEvent } from 'react';
import {
  TREATMENT_ADHERENCE_VALUES,
  TREATMENT_CODING_SYSTEMS,
  TREATMENT_INSTRUMENT_CODES,
  TREATMENT_OBSERVATION_KINDS,
  TREATMENT_OBSERVATION_SOURCES,
  TREATMENT_OUTCOME_CATEGORIES,
  treatmentObservationInputSchema,
  type TreatmentEpisodeDto,
  type TreatmentObservationInput,
} from '@telesphoros/shared-types';
import { NotSignedInError, SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { Textarea } from '@/components/ui/Textarea';
import { SubmitError } from '@/lib/api';
import {
  ADHERENCE_LABELS,
  announceTreatmentEpisodesChanged,
  INSTRUMENT_DEFAULT_UNITS,
  INSTRUMENT_LABELS,
  OBSERVATION_KIND_LABELS,
  OBSERVATION_SOURCE_LABELS,
  OUTCOME_CATEGORY_LABELS,
  recordTreatmentObservation,
} from '@/lib/treatmentEpisodes';

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function TreatmentObservationForm({ patientId, episode, onClose, onSaved }: { patientId: string; episode: TreatmentEpisodeDto; onClose: () => void; onSaved: () => void }) {
  const id = useId();
  const { apiFetch } = useAuth();
  const [kind, setKind] = useState<TreatmentObservationInput['observationKind']>(episode.hasBaseline ? 'follow-up' : 'baseline');
  const [observedOn, setObservedOn] = useState(localDate());
  const [observedTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [outcomeCategory, setOutcomeCategory] = useState<TreatmentObservationInput['outcomeCategory']>('not-assessed');
  const [instrumentCode, setInstrumentCode] = useState<NonNullable<TreatmentObservationInput['instrumentCode']> | ''>('');
  const [instrumentVersion, setInstrumentVersion] = useState('');
  const [codingSystem, setCodingSystem] = useState<NonNullable<TreatmentObservationInput['codingSystem']> | ''>('');
  const [codingCode, setCodingCode] = useState('');
  const [scoreValue, setScoreValue] = useState('');
  const [scoreUnitUcum, setScoreUnitUcum] = useState('');
  const [severityGrade, setSeverityGrade] = useState('');
  const [adherence, setAdherence] = useState<TreatmentObservationInput['adherence']>('not-assessed');
  const [source, setSource] = useState<TreatmentObservationInput['source']>('clinician-assessed');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const retry = useRef<{ body: string; id: string } | null>(null);

  const showSeverity = kind === 'adverse-event' || kind === 'discontinuation' || instrumentCode === 'CTCAE-v5';
  const showCustomCoding = instrumentCode === 'custom-coded';

  function handleInstrumentChange(next: string) {
    const typed = next as NonNullable<TreatmentObservationInput['instrumentCode']> | '';
    setInstrumentCode(typed);
    if (!typed) {
      setInstrumentVersion('');
      setCodingSystem('');
      setCodingCode('');
      return;
    }
    if (typed !== 'custom-coded') {
      setCodingSystem('');
      setCodingCode('');
    }
    const suggestedUnit = INSTRUMENT_DEFAULT_UNITS[typed];
    if (suggestedUnit && !scoreUnitUcum.trim()) setScoreUnitUcum(suggestedUnit);
    if (typed !== 'CTCAE-v5' && kind !== 'adverse-event' && kind !== 'discontinuation') setSeverityGrade('');
  }

  function handleKindChange(next: TreatmentObservationInput['observationKind']) {
    setKind(next);
    if (next === 'adverse-event' && outcomeCategory === 'not-assessed') setOutcomeCategory('worsened');
    if (next !== 'adverse-event' && next !== 'discontinuation' && instrumentCode !== 'CTCAE-v5') setSeverityGrade('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    const trimmedScore = scoreValue.trim();
    const parsedScore = trimmedScore === '' ? null : Number(trimmedScore);
    if (trimmedScore !== '' && (parsedScore === null || !Number.isFinite(parsedScore))) {
      setError('Enter a valid numeric score.');
      return;
    }
    const trimmedUnit = scoreUnitUcum.trim();
    const fields = {
      episodeVersionId: episode.id,
      observationKind: kind,
      observedOn,
      observedTimezone,
      outcomeCategory,
      instrumentCode: instrumentCode || null,
      instrumentVersion: instrumentCode && instrumentVersion.trim() ? instrumentVersion.trim() : null,
      codingSystem: showCustomCoding && codingSystem ? codingSystem : null,
      codingCode: showCustomCoding && codingCode.trim() ? codingCode.trim() : null,
      scoreValue: parsedScore,
      scoreUnitUcum: parsedScore !== null || trimmedUnit !== '' ? trimmedUnit || null : null,
      severityGrade: showSeverity && severityGrade !== '' ? Number(severityGrade) : null,
      adherence,
      source,
      note: note.trim() ? note.trim() : null,
    };
    const body = JSON.stringify(fields);
    if (retry.current?.body !== body) retry.current = { body, id: crypto.randomUUID() };
    const checked = treatmentObservationInputSchema.safeParse({ ...fields, requestId: retry.current.id });
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Check the observation fields.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await recordTreatmentObservation(apiFetch, patientId, episode.episodeId, checked.data);
      announceTreatmentEpisodesChanged();
      onSaved();
    } catch (caught) {
      if (caught instanceof SessionEndedError || caught instanceof NotSignedInError) return;
      setError(caught instanceof SubmitError ? caught.message : 'The observation could not be saved. Your draft is kept.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} aria-label="Record observation" className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4">
      <h4 className="font-medium">Record observation</h4>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-kind`}>Observation kind</Label>
          <NativeSelect id={`${id}-kind`} value={kind} disabled={busy} onChange={(event) => handleKindChange(event.target.value as TreatmentObservationInput['observationKind'])}>
            {TREATMENT_OBSERVATION_KINDS.map((value) => (
              <option key={value} value={value}>
                {OBSERVATION_KIND_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-date`}>Observed on</Label>
          <Input id={`${id}-date`} type="date" value={observedOn} max={localDate()} disabled={busy} required onChange={(event) => setObservedOn(event.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-outcome`}>Outcome</Label>
          <NativeSelect
            id={`${id}-outcome`}
            value={outcomeCategory}
            disabled={busy}
            onChange={(event) => setOutcomeCategory(event.target.value as TreatmentObservationInput['outcomeCategory'])}
          >
            {TREATMENT_OUTCOME_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {OUTCOME_CATEGORY_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-adherence`}>Adherence</Label>
          <NativeSelect id={`${id}-adherence`} value={adherence} disabled={busy} onChange={(event) => setAdherence(event.target.value as TreatmentObservationInput['adherence'])}>
            {TREATMENT_ADHERENCE_VALUES.map((value) => (
              <option key={value} value={value}>
                {ADHERENCE_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-instrument`}>Instrument (optional)</Label>
          <NativeSelect id={`${id}-instrument`} value={instrumentCode} disabled={busy} onChange={(event) => handleInstrumentChange(event.target.value)}>
            <option value="">None</option>
            {TREATMENT_INSTRUMENT_CODES.map((value) => (
              <option key={value} value={value}>
                {INSTRUMENT_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-source`}>Source</Label>
          <NativeSelect id={`${id}-source`} value={source} disabled={busy} onChange={(event) => setSource(event.target.value as TreatmentObservationInput['source'])}>
            {TREATMENT_OBSERVATION_SOURCES.map((value) => (
              <option key={value} value={value}>
                {OBSERVATION_SOURCE_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </div>
        {showCustomCoding && (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-coding-system`}>Coding system</Label>
              <NativeSelect
                id={`${id}-coding-system`}
                value={codingSystem}
                disabled={busy}
                required
                onChange={(event) => setCodingSystem(event.target.value as NonNullable<TreatmentObservationInput['codingSystem']> | '')}
              >
                <option value="">Select coding system</option>
                {TREATMENT_CODING_SYSTEMS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-coding-code`}>Coding code</Label>
              <Input id={`${id}-coding-code`} value={codingCode} disabled={busy} required maxLength={64} onChange={(event) => setCodingCode(event.target.value)} />
            </div>
          </>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-score`}>Score (optional)</Label>
          <Input id={`${id}-score`} type="number" step="any" value={scoreValue} disabled={busy} onChange={(event) => setScoreValue(event.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-unit`}>Score unit (UCUM)</Label>
          <Input
            id={`${id}-unit`}
            value={scoreUnitUcum}
            disabled={busy}
            maxLength={32}
            placeholder="{score}, mm[Hg], {INR}"
            onChange={(event) => setScoreUnitUcum(event.target.value)}
          />
        </div>
        {instrumentCode && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-instrument-version`}>Instrument version (optional)</Label>
            <Input
              id={`${id}-instrument-version`}
              value={instrumentVersion}
              disabled={busy}
              maxLength={32}
              placeholder="e.g. 5.0"
              onChange={(event) => setInstrumentVersion(event.target.value)}
            />
          </div>
        )}
        {showSeverity && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-severity`}>CTCAE severity grade (optional)</Label>
            <NativeSelect id={`${id}-severity`} value={severityGrade} disabled={busy} onChange={(event) => setSeverityGrade(event.target.value)}>
              <option value="">Not graded</option>
              <option value="1">Grade 1 — Mild</option>
              <option value="2">Grade 2 — Moderate</option>
              <option value="3">Grade 3 — Severe</option>
              <option value="4">Grade 4 — Life-threatening</option>
              <option value="5">Grade 5 — Fatal</option>
            </NativeSelect>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-note`}>Clinical note (optional)</Label>
        <Textarea id={`${id}-note`} value={note} disabled={busy} maxLength={1000} rows={2} onChange={(event) => setNote(event.target.value)} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? 'Saving…' : 'Save observation'}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
