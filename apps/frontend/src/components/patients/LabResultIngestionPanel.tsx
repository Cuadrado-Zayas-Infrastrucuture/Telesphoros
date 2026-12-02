import { type ChangeEvent, type FormEvent, useId, useState } from 'react';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { IngestionReceiptCard } from '@/components/patients/IngestionReceiptCard';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { SubmitError } from '@/lib/api';
import { ingestFhirResult, ingestHl7Result, MAX_INGESTION_FILE_BYTES, type IngestionReceiptDto, type LabOrderChannel } from '@/lib/labOrders';
import { INGESTION_WORDS, LAB_ORDERS_WORDS } from '@/lib/labOrdersWords';

/**
 * Spec 058 Slice 2: clinician-only fail-closed structured result ingestion workbench. Supports FHIR R4 Genomics JSON
 * (`POST /api/v1/lab-orders/ingest/fhir`) and HL7 v2 `ORU^R01` (`POST /api/v1/lab-orders/ingest/hl7`) via paste or
 * bounded (<= 2 MiB) local synthetic file load, displaying the returned immutable receipt immediately.
 */
export function LabResultIngestionPanel({ onIngested, onClose }: { onIngested: (receipt: IngestionReceiptDto) => void; onClose: () => void }) {
  const { apiFetch } = useAuth();
  const id = useId();
  const [format, setFormat] = useState<LabOrderChannel>('fhir-r4');
  const [payload, setPayload] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<IngestionReceiptDto | null>(null);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_INGESTION_FILE_BYTES) {
      setError(INGESTION_WORDS.fileTooLarge);
      return;
    }
    try {
      const text = await file.text();
      setPayload(text);
      setError(null);
    } catch {
      setError(INGESTION_WORDS.fileReadFailed);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = payload.trim();
    if (!trimmed) {
      setError(INGESTION_WORDS.validationEmpty);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = format === 'fhir-r4' ? await ingestFhirResult(apiFetch, trimmed) : await ingestHl7Result(apiFetch, trimmed);
      setReceipt(result);
      onIngested(result);
    } catch (caught: unknown) {
      if (caught instanceof SessionEndedError) return;
      setError(caught instanceof SubmitError ? caught.message : INGESTION_WORDS.submitFailed);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-base font-semibold text-foreground">{INGESTION_WORDS.workbenchHeading}</h3>
          <p className="text-xs text-muted-foreground">{LAB_ORDERS_WORDS.syntheticBanner}</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          {INGESTION_WORDS.closeWorkbench}
        </Button>
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-format`}>{INGESTION_WORDS.formatLabel}</Label>
            <NativeSelect
              id={`${id}-format`}
              value={format}
              onChange={(event) => {
                setFormat(event.target.value as LabOrderChannel);
                setError(null);
              }}
            >
              <option value="fhir-r4">FHIR R4 Genomics 3.0.0</option>
              <option value="hl7-v2">HL7 v2 ORU^R01</option>
            </NativeSelect>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-file`}>{INGESTION_WORDS.fileLabel}</Label>
            <input
              id={`${id}-file`}
              type="file"
              accept=".json,.hl7,.txt,application/json,text/plain"
              onChange={(event) => void handleFileChange(event)}
              className="h-control w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground file:mr-2 file:rounded file:border-0 file:bg-panel file:px-2 file:py-1 file:text-xs file:font-medium file:text-foreground"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor={`${id}-payload`}>{INGESTION_WORDS.payloadLabel}</Label>
          <textarea
            id={`${id}-payload`}
            rows={6}
            value={payload}
            onChange={(event) => {
              setPayload(event.target.value);
              setError(null);
            }}
            placeholder={format === 'fhir-r4' ? INGESTION_WORDS.payloadPlaceholderFhir : INGESTION_WORDS.payloadPlaceholderHl7}
            className="w-full rounded-lg border border-border bg-surface p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? INGESTION_WORDS.submitting : INGESTION_WORDS.submit}
          </Button>
        </div>
      </form>

      {receipt && <IngestionReceiptCard receipt={receipt} />}
    </div>
  );
}
