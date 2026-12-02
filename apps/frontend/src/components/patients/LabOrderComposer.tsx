import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { SubmitError } from '@/lib/api';
import {
  ALLOWLISTED_PGX_GENE_SYMBOLS,
  createLabOrder,
  SYNTHETIC_PANEL_PRESETS,
  type AllowlistedPgxGene,
  type CreateLabOrderResponse,
  type LabOrderChannel,
  type OrderPriority,
  type SpecimenType,
  type SyntheticPanelPreset,
  type TatTier,
} from '@/lib/labOrders';
import { LAB_ORDER_CHANNEL_LABELS, LAB_ORDERS_WORDS, PRIORITY_LABELS, SPECIMEN_LABELS, TAT_TIER_LABELS } from '@/lib/labOrdersWords';

const COPY_FEEDBACK_MS = 1800;

/**
 * Spec 058 Slice 1: clinician-only synthetic PGx lab order composer. Supports quick-select synthetic panel presets, individual allowlisted
 * pharmacogene toggles, FHIR R4 / HL7 v2 channel selection, and deterministic outbound payload preview with clipboard copy.
 */
export function LabOrderComposer({ patientId, onCreated, onClose }: { patientId: string; onCreated: (response: CreateLabOrderResponse) => void; onClose: () => void }) {
  const { apiFetch } = useAuth();
  const id = useId();
  const [channel, setChannel] = useState<LabOrderChannel>('fhir-r4');
  const [panelCode, setPanelCode] = useState('SYN-PGX-CUSTOM');
  const [panelDisplay, setPanelDisplay] = useState('Synthetic PGx Panel');
  const [specimenType, setSpecimenType] = useState<SpecimenType>('buccal-swab');
  const [priority, setPriority] = useState<OrderPriority>('routine');
  const [tatTier, setTatTier] = useState<TatTier>('expedited-48h');
  const [organization, setOrganization] = useState('');
  const [consentRecordId, setConsentRecordId] = useState('');
  const [selectedGenes, setSelectedGenes] = useState<AllowlistedPgxGene[]>(['CYP2C19', 'CYP2D6']);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateLabOrderResponse | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const applyPreset = (preset: SyntheticPanelPreset) => {
    setPanelCode(preset.panelCode);
    setPanelDisplay(preset.panelDisplay);
    setSelectedGenes([...preset.genes]);
    setError(null);
  };

  const toggleGene = (gene: AllowlistedPgxGene) => {
    setSelectedGenes((current) => (current.includes(gene) ? current.filter((g) => g !== gene) : [...current, gene]));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!organization.trim() || !panelCode.trim() || !panelDisplay.trim() || !consentRecordId.trim()) {
      setError(LAB_ORDERS_WORDS.validationRequired);
      return;
    }
    if (selectedGenes.length === 0) {
      setError(LAB_ORDERS_WORDS.validationGenes);
      return;
    }
    setPending(true);
    try {
      const response = await createLabOrder(apiFetch, {
        patientId,
        channel,
        orderingOrganization: organization.trim(),
        panelCode: panelCode.trim(),
        panelDisplay: panelDisplay.trim(),
        targetGenes: selectedGenes,
        specimenType,
        priority,
        tatTier,
        consentRecordId: consentRecordId.trim(),
      });
      setCreated(response);
      onCreated(response);
    } catch (caught: unknown) {
      if (caught instanceof SessionEndedError) return;
      setError(caught instanceof SubmitError ? caught.message : LAB_ORDERS_WORDS.createFailed);
    } finally {
      setPending(false);
    }
  };

  const payloadText = created ? (created.outboundPayload.hl7Message ?? JSON.stringify(created.outboundPayload.fhirBundle ?? {}, null, 2)) : null;

  const copyPayload = async () => {
    if (!payloadText) return;
    if (resetTimer.current) clearTimeout(resetTimer.current);
    try {
      await navigator.clipboard.writeText(payloadText);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    resetTimer.current = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  };

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{LAB_ORDERS_WORDS.presetsLabel}</p>
          <div className="flex flex-wrap gap-2">
            {SYNTHETIC_PANEL_PRESETS.map((preset) => (
              <Button key={preset.id} type="button" size="sm" variant="outline" onClick={() => applyPreset(preset)}>
                {preset.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-channel`}>{LAB_ORDERS_WORDS.channelLabel}</Label>
            <NativeSelect id={`${id}-channel`} value={channel} onChange={(e) => setChannel(e.target.value as LabOrderChannel)}>
              <option value="fhir-r4">{LAB_ORDER_CHANNEL_LABELS['fhir-r4']} (Bundle)</option>
              <option value="hl7-v2">{LAB_ORDER_CHANNEL_LABELS['hl7-v2']} (OML^O21)</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-specimen`}>{LAB_ORDERS_WORDS.specimenLabel}</Label>
            <NativeSelect id={`${id}-specimen`} value={specimenType} onChange={(e) => setSpecimenType(e.target.value as SpecimenType)}>
              {Object.entries(SPECIMEN_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-priority`}>{LAB_ORDERS_WORDS.priorityLabel}</Label>
            <NativeSelect id={`${id}-priority`} value={priority} onChange={(e) => setPriority(e.target.value as OrderPriority)}>
              {Object.entries(PRIORITY_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-tat`}>{LAB_ORDERS_WORDS.tatTierLabel}</Label>
            <NativeSelect id={`${id}-tat`} value={tatTier} onChange={(e) => setTatTier(e.target.value as TatTier)}>
              {Object.entries(TAT_TIER_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-org`}>{LAB_ORDERS_WORDS.organizationLabel}</Label>
            <Input id={`${id}-org`} value={organization} onChange={(e) => setOrganization(e.target.value)} maxLength={120} required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-consent`}>{LAB_ORDERS_WORDS.consentLabel}</Label>
            <Input id={`${id}-consent`} value={consentRecordId} onChange={(e) => setConsentRecordId(e.target.value)} maxLength={96} required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-panel-code`}>{LAB_ORDERS_WORDS.panelCodeLabel}</Label>
            <Input id={`${id}-panel-code`} value={panelCode} onChange={(e) => setPanelCode(e.target.value)} maxLength={40} required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-panel-display`}>{LAB_ORDERS_WORDS.panelDisplayLabel}</Label>
            <Input id={`${id}-panel-display`} value={panelDisplay} onChange={(e) => setPanelDisplay(e.target.value)} maxLength={160} required />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{LAB_ORDERS_WORDS.genesLabel}</p>
          <div role="group" aria-label={LAB_ORDERS_WORDS.genesLabel} className="flex flex-wrap gap-2">
            {ALLOWLISTED_PGX_GENE_SYMBOLS.map((gene) => {
              const checked = selectedGenes.includes(gene);
              return (
                <Button key={gene} type="button" size="sm" variant={checked ? 'default' : 'outline'} aria-pressed={checked} onClick={() => toggleGene(gene)}>
                  {gene}
                </Button>
              );
            })}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" pending={pending} pendingLabel={LAB_ORDERS_WORDS.submitting}>
            {LAB_ORDERS_WORDS.submit}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            {LAB_ORDERS_WORDS.closeComposer}
          </Button>
        </div>
      </form>

      {created && payloadText && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              {LAB_ORDERS_WORDS.payloadHeading} ({LAB_ORDER_CHANNEL_LABELS[created.outboundPayload.channel]})
            </h3>
            <Button type="button" size="sm" variant="outline" onClick={copyPayload}>
              {copyState === 'copied' ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
              {copyState === 'copied' ? LAB_ORDERS_WORDS.copiedPayload : copyState === 'failed' ? LAB_ORDERS_WORDS.copyFailed : LAB_ORDERS_WORDS.copyPayload}
            </Button>
          </div>
          <span className="sr-only" role="status" aria-live="polite">
            {copyState === 'copied' ? LAB_ORDERS_WORDS.copiedAnnouncement : copyState === 'failed' ? LAB_ORDERS_WORDS.copyFailedAnnouncement : ''}
          </span>
          <p className="font-mono text-xs text-muted-foreground">
            {LAB_ORDERS_WORDS.shaLabel} {created.outboundPayload.sha256}
          </p>
          <pre className="max-h-60 overflow-auto rounded border border-divider bg-surface p-3 font-mono text-xs">{payloadText}</pre>
        </div>
      )}
    </div>
  );
}
