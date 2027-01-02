import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, FileInput, FileJson, PencilLine } from 'lucide-react';
import type { PatientDto } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { parseIntake, sampleCollection, type Intake } from '@/lib/ehrIntake';
import { EhrIdentity } from './EhrIdentity';
import { EhrMedications } from './EhrMedications';

export function EhrIntake() {
  const [source, setSource] = useState<{ data: Intake; sample: boolean } | null>(null);
  const [confirmed, setConfirmed] = useState<{ chart: PatientDto; version: number; linkId: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const step = confirmed ? 2 : source ? 1 : 0;
  async function load(file?: File) {
    setLoading(true);
    setFailed(false);
    try {
      if (file && file.size > 512 * 1024) throw new Error();
      setSource({ data: parseIntake(file ? JSON.parse(await file.text()) : sampleCollection), sample: !file });
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="ehr-intake flex flex-col gap-3 rounded-xl border border-divider bg-panel p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className={source ? 'sr-only' : 'text-2xl font-semibold'}>Import from EHR</h1>
          <p className="text-sm font-medium text-muted-foreground">Synthetic only. No live EHR connection.</p>
        </div>
        {!confirmed && (
          <Button variant="outline" size="sm" asChild>
            <Link to="/patients/new">
              <PencilLine aria-hidden="true" className="size-4" />
              Enter manually
            </Link>
          </Button>
        )}
      </div>
      <ol aria-label="Intake progress" className="flex flex-wrap items-center gap-y-2 border-b border-divider pb-3 text-xs sm:text-sm">
        {['Source', 'Identity', 'Medications'].map((label, index) => (
          <li
            key={label}
            aria-current={index === step ? 'step' : undefined}
            className={`flex items-center gap-1 last:grow-0 grow sm:gap-2 ${index === step ? 'font-semibold text-primary' : 'font-medium text-muted-foreground'}`}
          >
            <span
              className={`flex size-5 items-center justify-center rounded-full sm:size-6 ${index === step ? 'bg-primary text-primary-foreground' : index < step ? 'bg-muted text-primary' : 'border border-divider bg-surface'}`}
            >
              {index < step ? (
                <>
                  <Check className="size-4" aria-hidden="true" />
                  <span className="sr-only">Completed</span>
                </>
              ) : (
                index + 1
              )}
            </span>
            {label}
            {index < 2 && <span aria-hidden="true" className={`mx-1 h-px flex-1 sm:mx-2 ${index < step ? 'bg-primary' : 'bg-divider'}`} />}
          </li>
        ))}
      </ol>
      {!source ? (
        <section className="flex flex-col items-start gap-4 py-2">
          <div className="flex items-center gap-3">
            <FileInput className="size-7 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <h2 className="text-xl font-semibold">Choose a patient record</h2>
              <p className="mt-1 text-sm text-muted-foreground">Review one patient and their medication orders before saving anything.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative inline-flex min-h-control cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
              <FileJson className="size-4" aria-hidden="true" />
              Choose FHIR file
              <input
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                type="file"
                accept=".json,application/json,application/fhir+json"
                disabled={loading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void load(f);
                }}
              />
            </label>
            <Button variant="outline" disabled={loading} onClick={() => void load()}>
              Use sample record
            </Button>
          </div>
          {loading && <p role="status">Checking record…</p>}
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              Import stopped. Check the synthetic.example source, file format, tag and patient references. Nothing was saved.
            </p>
          )}
          <details className="w-full border-t border-divider text-sm">
            <summary className="min-h-control cursor-pointer py-3 font-medium">File requirements</summary>
            <p>Use the sample format with a synthetic.example source. FHIR R4 collection JSON up to 512 KB, one Patient and up to 30 MedicationRequest entries for that patient.</p>
            <a
              className="inline-flex min-h-control items-center text-primary underline"
              download="synthetic-intake.json"
              href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(sampleCollection, null, 2))}`}
            >
              Download sample file
            </a>
          </details>
        </section>
      ) : confirmed ? (
        <EhrMedications source={source.data} {...confirmed} />
      ) : (
        <EhrIdentity source={source.data} initialCode={source.sample ? 'SYN-004' : ''} onConfirmed={setConfirmed} onReset={() => setSource(null)} />
      )}
    </div>
  );
}
