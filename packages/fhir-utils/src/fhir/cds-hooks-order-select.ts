import { createHash } from 'node:crypto';
import { z } from 'zod';

const RXNORM_SYSTEM = 'http://www.nlm.nih.gov/research/umls/rxnorm';
const SYNTHETIC_RXCUI_SYSTEM = 'https://telesphoros.app/synthetic-rxcui';
const SNOMED_SYSTEM = 'http://snomed.info/sct';
const ICD10_SYSTEMS = new Set(['http://hl7.org/fhir/sid/icd-10-cm', 'http://hl7.org/fhir/sid/icd-10']);

const NUMERIC_RXCUI = /^[1-9][0-9]{0,15}$/;
const SYNTHETIC_RXCUI = /^syn-rxcui-[a-z0-9][a-z0-9-]{0,39}$/;
const FHIR_ID = /^[A-Za-z0-9.-]{1,64}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const NON_CLINICAL_DISCLOSURE = 'Synthetic / Not approved for clinical use. This does not mean it is safe.';
const CDS_SOURCE_LABEL = 'Telesphoros PGx CDS (Synthetic — Not for Clinical Use)';

/** CDS Hooks 2.0 discovery descriptor for `order-select` PGx decision support. */
export const CDS_HOOKS_ORDER_SELECT_SERVICE = {
  hook: 'order-select',
  id: 'telesphoros-pgx-order-select',
  title: 'Telesphoros PGx Order-Select Decision Support (Synthetic)',
  description: 'Deterministic, fail-closed pharmacogenomic guidance for selected draft medication orders. Synthetic only; not approved for clinical use.',
  prefetch: {
    patient: 'Patient/{{context.patientId}}',
    conditions: 'Condition?patient={{context.patientId}}&clinical-status=active',
  },
} as const;

/** CDS Hooks 2.0 discovery descriptor for `order-sign` PGx decision support with active-medication phenoconversion prefetch. */
export const CDS_HOOKS_ORDER_SIGN_SERVICE = {
  hook: 'order-sign',
  id: 'telesphoros-pgx-order-sign',
  title: 'Telesphoros PGx Order-Sign Decision Support (Synthetic)',
  description: 'Deterministic, fail-closed pharmacogenomic and phenoconversion guidance before signing draft medication orders. Synthetic only; not approved for clinical use.',
  prefetch: {
    patient: 'Patient/{{context.patientId}}',
    conditions: 'Condition?patient={{context.patientId}}&clinical-status=active',
    medications: 'MedicationRequest?patient={{context.patientId}}&status=active',
  },
} as const;

const codingSchema = z.object({
  system: z.string().min(1).max(256).optional(),
  code: z.string().min(1).max(64).optional(),
  display: z.string().max(200).optional(),
});

const codeableConceptSchema = z.object({
  coding: z.array(codingSchema).max(20).optional(),
  text: z.string().max(300).optional(),
});

const medicationRequestSchema = z.object({
  resourceType: z.literal('MedicationRequest'),
  id: z.string().regex(FHIR_ID).optional(),
  status: z.string().max(40).optional(),
  intent: z.string().max(40).optional(),
  subject: z.object({ reference: z.string().min(1).max(128).optional() }).optional(),
  medicationCodeableConcept: codeableConceptSchema.optional(),
  reasonCode: z.array(codeableConceptSchema).max(20).optional(),
});

const conditionSchema = z.object({
  resourceType: z.literal('Condition'),
  id: z.string().regex(FHIR_ID).optional(),
  clinicalStatus: codeableConceptSchema.optional(),
  subject: z.object({ reference: z.string().min(1).max(128).optional() }).optional(),
  code: codeableConceptSchema.optional(),
});

const patientPrefetchSchema = z.object({
  resourceType: z.literal('Patient'),
  id: z.string().regex(FHIR_ID).optional(),
  birthDate: z.string().max(32).optional(),
});

const bundleEntrySchema = z.object({
  fullUrl: z.string().max(256).optional(),
  resource: z.unknown(),
});

const bundleSchema = z.object({
  resourceType: z.literal('Bundle'),
  entry: z.array(bundleEntrySchema).max(50).optional(),
});

const prefetchSchema = z
  .object({
    patient: patientPrefetchSchema.optional(),
    conditions: bundleSchema.optional(),
    medications: bundleSchema.optional(),
  })
  .optional();

const orderSelectRequestSchema = z.object({
  hook: z.literal('order-select'),
  hookInstance: z.string().min(1).max(128),
  context: z.object({
    userId: z.string().min(1).max(128),
    patientId: z.string().regex(FHIR_ID),
    selections: z.array(z.string().min(1).max(128)).min(1).max(50),
    draftOrders: bundleSchema,
  }),
  prefetch: prefetchSchema,
});

const orderSignRequestSchema = z.object({
  hook: z.literal('order-sign'),
  hookInstance: z.string().min(1).max(128),
  context: z.object({
    userId: z.string().min(1).max(128),
    patientId: z.string().regex(FHIR_ID),
    draftOrders: bundleSchema,
  }),
  prefetch: prefetchSchema,
});

export interface CdsParsedOrder {
  readonly orderId: string;
  readonly rxcui: string;
}

export interface CdsParsedIndication {
  readonly system: 'snomed' | 'icd10';
  readonly code: string;
}

export interface CdsParsedOrderSelect {
  readonly hookInstance: string;
  readonly userId: string;
  readonly patientId: string;
  readonly population: 'adult' | 'pediatric' | undefined;
  readonly orders: readonly CdsParsedOrder[];
  readonly unmappedOrderIds: readonly string[];
  readonly indications: readonly CdsParsedIndication[];
  readonly activeMedicationRxcuis: readonly string[];
}

export type CdsOrderSelectParseResult =
  { readonly ok: true; readonly value: CdsParsedOrderSelect } | { readonly ok: false; readonly reason: 'invalid-request' | 'patient-mismatch' };

/** Verified FDA strong/moderate inhibitor or inducer entry used for non-inferential phenoconversion notices. */
export interface CdsGeneModifierInput {
  readonly rxcui: string;
  readonly ingredient: string;
  readonly gene: string;
  readonly effect: 'inhibitor' | 'inducer';
  readonly strength: 'strong' | 'moderate';
}

export interface CdsPgxCitation {
  readonly guidelineId: string;
  readonly guidelineVersion: string;
  readonly sourceUrl: string;
  readonly locator: {
    readonly table: string;
    readonly row: string;
    readonly column: string | null;
  };
}

export interface CdsPgxGuidanceContext {
  readonly indication?: {
    readonly system: 'snomed' | 'icd10';
    readonly code: string;
  };
  readonly population?: 'adult' | 'pediatric' | 'all';
}

/** FDA 2026 Criterion 4 independent review basis metadata surfaced on CDS Hooks cards. */
export interface CdsPgxReviewBasis {
  readonly diplotype?: string;
  readonly phenotype?: string;
  readonly assayMethod?: string;
  readonly referenceCertainty?: 'confirmed-reference' | 'assumed-reference-not-assayed' | 'confirmed-variant' | 'confirmed-variant-unphased-cnv' | 'no-call';
  readonly manifestSha256?: string;
  readonly ontologyHash?: string;
  readonly clinicalExclusions?: string;
}

/** Alternative medication option for non-directive CDS Hooks 2.0 order replacement suggestions. */
export interface CdsPgxAlternativeOption {
  readonly rxcui: string;
  readonly display: string;
  readonly dosageText?: string;
  readonly clinicalNote?: string;
}

export interface CdsHooksOverrideReason {
  readonly code: string;
  readonly system: string;
  readonly display: string;
}

export interface CdsPgxGuidanceInput {
  readonly rxcui: string;
  readonly drug: string;
  readonly genes: readonly string[];
  readonly outcome: 'shown' | 'held' | 'no-published-recommendation' | 'abstained' | 'no-guideline';
  readonly strength: 'Strong' | 'Moderate' | 'Optional' | 'No recommendation' | null;
  readonly recommendationText: string | null;
  readonly implication: string | null;
  readonly reasonCode: string | null;
  readonly citation: CdsPgxCitation | null;
  readonly context?: CdsPgxGuidanceContext;
  readonly reviewBasis?: CdsPgxReviewBasis;
  readonly alternatives?: readonly CdsPgxAlternativeOption[];
  readonly overrideReasons?: readonly CdsHooksOverrideReason[];
}

export interface CdsHooksLink {
  readonly label: string;
  readonly url: string;
  readonly type: 'smart' | 'absolute';
}

export interface CdsHooksSuggestionAction {
  readonly type: 'create' | 'update' | 'delete';
  readonly description: string;
  readonly resourceId?: string;
  readonly resource?: Readonly<Record<string, unknown>>;
}

export interface CdsHooksSuggestion {
  readonly label: string;
  readonly uuid: string;
  readonly isRecommended?: boolean;
  readonly actions: readonly CdsHooksSuggestionAction[];
}

export interface CdsHooksCard {
  readonly uuid: string;
  readonly summary: string;
  readonly detail: string;
  readonly indicator: 'info' | 'warning' | 'critical';
  readonly source: {
    readonly label: string;
    readonly url?: string;
  };
  readonly selectionBehavior?: 'at-most-one' | 'any';
  readonly suggestions?: readonly CdsHooksSuggestion[];
  readonly overrideReasons?: readonly CdsHooksOverrideReason[];
  readonly links?: readonly CdsHooksLink[];
}

export interface CdsHooksResponse {
  readonly cards: readonly CdsHooksCard[];
}

function deterministicUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function extractRxcui(concept: z.infer<typeof codeableConceptSchema> | undefined): string | null {
  if (!concept?.coding) return null;
  for (const coding of concept.coding) {
    if (!coding.system || !coding.code) continue;
    if (coding.system === RXNORM_SYSTEM && NUMERIC_RXCUI.test(coding.code)) return coding.code;
    if (coding.system === SYNTHETIC_RXCUI_SYSTEM && SYNTHETIC_RXCUI.test(coding.code)) return coding.code;
  }
  return null;
}

function extractIndicationsFromConcept(concept: z.infer<typeof codeableConceptSchema> | undefined, out: CdsParsedIndication[], seen: Set<string>): void {
  if (!concept?.coding) return;
  for (const coding of concept.coding) {
    if (!coding.system || !coding.code) continue;
    let system: 'snomed' | 'icd10' | null = null;
    if (coding.system === SNOMED_SYSTEM) system = 'snomed';
    else if (ICD10_SYSTEMS.has(coding.system)) system = 'icd10';
    if (!system) continue;
    const key = `${system}:${coding.code.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ system, code: coding.code });
    }
  }
}

function isConditionActive(condition: z.infer<typeof conditionSchema>): boolean {
  const codings = condition.clinicalStatus?.coding;
  if (!codings || codings.length === 0) return true;
  return codings.some((c) => c.code === 'active');
}

function derivePopulation(birthDate: string | undefined, asOfDate: string | undefined): 'adult' | 'pediatric' | undefined {
  if (!birthDate || !asOfDate || !ISO_DATE.test(birthDate) || !ISO_DATE.test(asOfDate)) return undefined;
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [ay, am, ad] = asOfDate.split('-').map(Number) as [number, number, number];
  let age = ay - by;
  if (am < bm || (am === bm && ad < bd)) age -= 1;
  if (age < 0 || age > 130) return undefined;
  return age < 18 ? 'pediatric' : 'adult';
}

function parseHookBody(
  hookInstance: string,
  userId: string,
  patientId: string,
  draftOrders: z.infer<typeof bundleSchema>,
  selectionSet: Set<string> | null,
  prefetch: z.infer<typeof prefetchSchema>,
  asOfDate: string | undefined,
): CdsOrderSelectParseResult {
  const expectedPatientRef = `Patient/${patientId}`;

  if (prefetch?.patient?.id !== undefined && prefetch.patient.id !== patientId) {
    return { ok: false, reason: 'patient-mismatch' };
  }

  const orders: CdsParsedOrder[] = [];
  const unmappedOrderIds: string[] = [];
  const indications: CdsParsedIndication[] = [];
  const seenIndications = new Set<string>();
  const activeMedicationRxcuis: string[] = [];
  const seenActiveMeds = new Set<string>();

  for (const entry of draftOrders.entry ?? []) {
    const med = medicationRequestSchema.safeParse(entry.resource);
    if (!med.success) continue;
    const req = med.data;
    if (req.subject?.reference !== expectedPatientRef) {
      return { ok: false, reason: 'patient-mismatch' };
    }
    const orderId = req.id ?? '';
    const ref = orderId ? `MedicationRequest/${orderId}` : '';
    if (selectionSet !== null) {
      const isSelected = (ref !== '' && selectionSet.has(ref)) || (entry.fullUrl !== undefined && selectionSet.has(entry.fullUrl));
      if (!isSelected) continue;
    }

    for (const reason of req.reasonCode ?? []) {
      extractIndicationsFromConcept(reason, indications, seenIndications);
    }

    const rxcui = extractRxcui(req.medicationCodeableConcept);
    if (rxcui) {
      orders.push({ orderId: orderId || entry.fullUrl || rxcui, rxcui });
    } else {
      unmappedOrderIds.push(orderId || entry.fullUrl || 'unknown-order');
    }
  }

  for (const entry of prefetch?.conditions?.entry ?? []) {
    const cond = conditionSchema.safeParse(entry.resource);
    if (!cond.success) continue;
    if (cond.data.subject?.reference !== undefined && cond.data.subject.reference !== expectedPatientRef) {
      return { ok: false, reason: 'patient-mismatch' };
    }
    if (!isConditionActive(cond.data)) continue;
    extractIndicationsFromConcept(cond.data.code, indications, seenIndications);
  }

  for (const entry of prefetch?.medications?.entry ?? []) {
    const med = medicationRequestSchema.safeParse(entry.resource);
    if (!med.success) continue;
    if (med.data.subject?.reference !== undefined && med.data.subject.reference !== expectedPatientRef) {
      return { ok: false, reason: 'patient-mismatch' };
    }
    if (med.data.status !== undefined && med.data.status !== 'active') continue;
    const rxcui = extractRxcui(med.data.medicationCodeableConcept);
    if (rxcui && !seenActiveMeds.has(rxcui)) {
      seenActiveMeds.add(rxcui);
      activeMedicationRxcuis.push(rxcui);
    }
  }

  const population = derivePopulation(prefetch?.patient?.birthDate, asOfDate);

  return {
    ok: true,
    value: {
      hookInstance,
      userId,
      patientId,
      population,
      orders,
      unmappedOrderIds,
      indications,
      activeMedicationRxcuis,
    },
  };
}

/**
 * Pure, fail-closed parser for a CDS Hooks 2.0 `order-select` request.
 * Enforces exact patient-subject alignment across `draftOrders` and `prefetch`,
 * extracts exact RxNorm codes (never guessing from free text), and extracts active SNOMED/ICD-10 indications.
 */
export function parseCdsHooksOrderSelectRequest(raw: unknown, options: { asOfDate?: string } = {}): CdsOrderSelectParseResult {
  const parsed = orderSelectRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'invalid-request' };
  const { hookInstance, context, prefetch } = parsed.data;
  return parseHookBody(hookInstance, context.userId, context.patientId, context.draftOrders, new Set(context.selections), prefetch, options.asOfDate);
}

/**
 * Pure, fail-closed parser for a CDS Hooks 2.0 `order-sign` request.
 * Evaluates all `MedicationRequest` resources in `context.draftOrders` and extracts active concomitant medications
 * from `prefetch.medications` for phenoconversion modifier notices.
 */
export function parseCdsHooksOrderSignRequest(raw: unknown, options: { asOfDate?: string } = {}): CdsOrderSelectParseResult {
  const parsed = orderSignRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'invalid-request' };
  const { hookInstance, context, prefetch } = parsed.data;
  return parseHookBody(hookInstance, context.userId, context.patientId, context.draftOrders, null, prefetch, options.asOfDate);
}

function matchesGuidanceContext(guidance: CdsPgxGuidanceInput, parsed: CdsParsedOrderSelect): boolean {
  const ctx = guidance.context;
  if (!ctx) return true;
  if (ctx.indication) {
    const matchedInd = parsed.indications.some((ind) => ind.system === ctx.indication!.system && ind.code.toLowerCase() === ctx.indication!.code.toLowerCase());
    if (!matchedInd) return false;
  }
  if (ctx.population && ctx.population !== 'all') {
    if (parsed.population !== ctx.population) return false;
  }
  return true;
}

function formatCitation(citation: CdsPgxCitation | null): string {
  if (!citation) return '';
  const col = citation.locator.column ? `, ${citation.locator.column}` : '';
  return `Citation: ${citation.guidelineId} (${citation.guidelineVersion}), ${citation.locator.table} / ${citation.locator.row}${col}.`;
}

function matchingPhenoconversionNotices(genes: readonly string[], activeRxcuis: readonly string[], geneModifiers: readonly CdsGeneModifierInput[] | undefined): string[] {
  if (!geneModifiers || geneModifiers.length === 0 || activeRxcuis.length === 0) return [];
  const geneSet = new Set(genes.map((g) => g.toUpperCase()));
  const activeSet = new Set(activeRxcuis);
  const seen = new Set<string>();
  const matched: CdsGeneModifierInput[] = [];
  for (const mod of geneModifiers) {
    if (!activeSet.has(mod.rxcui) || !geneSet.has(mod.gene.toUpperCase())) continue;
    const key = `${mod.gene.toUpperCase()}:${mod.rxcui}:${mod.effect}:${mod.strength}`;
    if (!seen.has(key)) {
      seen.add(key);
      matched.push(mod);
    }
  }
  matched.sort((a, b) => a.gene.localeCompare(b.gene) || a.ingredient.localeCompare(b.ingredient));
  return matched.map(
    (m) =>
      `Phenoconversion notice: active medication ${m.ingredient} (RxCUI ${m.rxcui}) is a ${m.strength} ${m.gene} ${m.effect}; effective phenotype may differ from genotype — do not assume genotype alone predicts response.`,
  );
}

export interface CdsHooksResponseOptions {
  readonly smartAppUrl?: string;
  readonly geneModifiers?: readonly CdsGeneModifierInput[];
}

/**
 * Pure, deterministic builder turning a parsed CDS Hooks `order-select` or `order-sign` request and PGx guidance inputs into CDS Hooks 2.0 `Card[]`.
 * - Silent (`{ cards: [] }`) when no order's RxCUI matches a PGx guideline (zero alert fatigue).
 * - Fails closed with an explicit hold card (never leaking wording) when context is missing/ambiguous or the result is held/disputed.
 * - Appends non-inferential phenoconversion notices when active concomitant medications match verified strong/moderate gene modifiers.
 */
export function buildCdsHooksOrderSelectResponse(
  parsed: CdsParsedOrderSelect,
  guidanceList: readonly CdsPgxGuidanceInput[],
  options: CdsHooksResponseOptions = {},
): CdsHooksResponse {
  const cards: CdsHooksCard[] = [];
  const links: readonly CdsHooksLink[] | undefined = options.smartAppUrl ? [{ label: 'Inspect PGx evidence in Telesphoros', url: options.smartAppUrl, type: 'smart' }] : undefined;

  for (const order of parsed.orders) {
    const candidates = guidanceList.filter((g) => g.rxcui === order.rxcui);
    if (candidates.length === 0) continue;

    const hasContextScoped = candidates.some((g) => g.context !== undefined);
    let selected: CdsPgxGuidanceInput | null = null;

    if (!hasContextScoped && candidates.length === 1) {
      selected = candidates[0]!;
    } else {
      const matched = candidates.filter((g) => matchesGuidanceContext(g, parsed));
      if (matched.length === 1) {
        selected = matched[0]!;
      } else {
        const drugLabel = candidates[0]!.drug;
        const candidateGenes = [...new Set(candidates.flatMap((c) => c.genes))].sort();
        const genesLabel = candidateGenes.join(', ');
        const phenoNotices = matchingPhenoconversionNotices(candidateGenes, parsed.activeMedicationRxcuis, options.geneModifiers);
        cards.push({
          uuid: deterministicUuid(`${parsed.hookInstance}:${order.orderId}:${order.rxcui}:held:clinical-context-required`),
          summary: `PGx guidance held for ${drugLabel} (${genesLabel}) — clinical context required`,
          detail: [
            `Reason code: clinical-context-required. Multiple or context-scoped guidelines exist for ${drugLabel}, and the active encounter context did not uniquely resolve one guideline.`,
            'Review the patient PGx evidence and clinical indication before prescribing.',
            ...phenoNotices,
            NON_CLINICAL_DISCLOSURE,
          ].join(' '),
          indicator: 'warning',
          source: { label: CDS_SOURCE_LABEL },
          ...(links ? { links } : {}),
        });
        continue;
      }
    }

    if (selected.outcome === 'no-guideline' || selected.outcome === 'abstained') continue;

    const genesLabel = selected.genes.join(', ');
    const phenoNotices = matchingPhenoconversionNotices(selected.genes, parsed.activeMedicationRxcuis, options.geneModifiers);

    if (selected.outcome === 'held') {
      const reason = selected.reasonCode ?? 'held';
      const detailParts = [
        `PGx guidance is held for ${selected.drug} (${genesLabel}). Reason code: ${reason}.`,
        'No recommendation wording is shown while this result is held.',
        ...phenoNotices,
        formatCitation(selected.citation),
        NON_CLINICAL_DISCLOSURE,
      ].filter(Boolean);
      cards.push({
        uuid: deterministicUuid(`${parsed.hookInstance}:${order.orderId}:${order.rxcui}:held:${reason}:${selected.citation?.guidelineId ?? 'none'}`),
        summary: `PGx guidance held for ${selected.drug} (${genesLabel})`,
        detail: detailParts.join(' '),
        indicator: 'warning',
        source: {
          label: CDS_SOURCE_LABEL,
          ...(selected.citation?.sourceUrl ? { url: selected.citation.sourceUrl } : {}),
        },
        ...(links ? { links } : {}),
      });
      continue;
    }

    if (selected.outcome === 'shown' || selected.outcome === 'no-published-recommendation') {
      const baseWarning = selected.outcome === 'shown' && (selected.strength === 'Strong' || selected.strength === 'Moderate');
      const indicator: CdsHooksCard['indicator'] = baseWarning || phenoNotices.length > 0 ? 'warning' : 'info';
      const basisLines = formatReviewBasis(selected.reviewBasis);
      const detailParts = [
        selected.recommendationText ?? `No published recommendation for ${selected.drug} (${genesLabel}).`,
        selected.implication ?? '',
        ...basisLines,
        ...phenoNotices,
        formatCitation(selected.citation),
        NON_CLINICAL_DISCLOSURE,
      ].filter(Boolean);

      const suggestions =
        selected.outcome === 'shown' && selected.alternatives && selected.alternatives.length > 0
          ? buildReplacementSuggestions(parsed.hookInstance, parsed.patientId, order, selected.drug, selected.alternatives)
          : undefined;
      const overrideReasons = selected.outcome === 'shown' && selected.overrideReasons && selected.overrideReasons.length > 0 ? selected.overrideReasons : undefined;

      cards.push({
        uuid: deterministicUuid(`${parsed.hookInstance}:${order.orderId}:${order.rxcui}:${selected.outcome}:${selected.citation?.guidelineId ?? 'none'}`),
        summary: `PGx guidance (${selected.strength ?? 'Notice'}): ${selected.drug} / ${genesLabel}`,
        detail: detailParts.join(' '),
        indicator,
        source: {
          label: CDS_SOURCE_LABEL,
          ...(selected.citation?.sourceUrl ? { url: selected.citation.sourceUrl } : {}),
        },
        ...(suggestions ? { selectionBehavior: 'at-most-one' as const, suggestions } : {}),
        ...(overrideReasons ? { overrideReasons } : {}),
        ...(links ? { links } : {}),
      });
    }
  }

  return { cards };
}

function formatReviewBasis(basis: CdsPgxReviewBasis | undefined): string[] {
  if (!basis) return [];
  const lines: string[] = [];
  if (basis.diplotype || basis.phenotype) {
    const parts = [basis.diplotype ? `diplotype ${basis.diplotype}` : '', basis.phenotype ? `phenotype ${basis.phenotype}` : ''].filter(Boolean);
    lines.push(`Clinical basis: ${parts.join(' / ')}.`);
  }
  if (basis.assayMethod || basis.referenceCertainty) {
    const parts = [basis.assayMethod ?? '', basis.referenceCertainty ? `certainty: ${basis.referenceCertainty}` : ''].filter(Boolean);
    lines.push(`Assay coverage: ${parts.join(' (')}${basis.assayMethod && basis.referenceCertainty ? ')' : ''}.`);
  }
  if (basis.ontologyHash || basis.manifestSha256) {
    const parts = [basis.ontologyHash ? `Ontology:${basis.ontologyHash.slice(0, 12)}` : '', basis.manifestSha256 ? `ACM:${basis.manifestSha256.slice(0, 12)}` : ''].filter(Boolean);
    lines.push(`Provenance: ${parts.join(' | ')}.`);
  }
  if (basis.clinicalExclusions) {
    lines.push(`Limitations: ${basis.clinicalExclusions}`);
  }
  return lines;
}

function buildReplacementSuggestions(
  hookInstance: string,
  patientId: string,
  order: CdsParsedOrder,
  originalDrug: string,
  alternatives: readonly CdsPgxAlternativeOption[],
): CdsHooksSuggestion[] {
  const deleteRef = order.orderId.startsWith('MedicationRequest/') ? order.orderId : `MedicationRequest/${order.orderId}`;
  return alternatives.map((alt, index) => {
    const note = alt.clinicalNote ? ` (${alt.clinicalNote})` : '';
    const resource: Record<string, unknown> = {
      resourceType: 'MedicationRequest',
      status: 'draft',
      intent: 'order',
      subject: { reference: `Patient/${patientId}` },
      medicationCodeableConcept: {
        coding: [{ system: RXNORM_SYSTEM, code: alt.rxcui, display: alt.display }],
        text: alt.display,
      },
      ...(alt.dosageText ? { dosageInstruction: [{ text: alt.dosageText }] } : {}),
    };
    return {
      label: `Option ${index + 1}: Consider replacing ${originalDrug} with ${alt.display}${note}`,
      uuid: deterministicUuid(`${hookInstance}:${order.orderId}:replace:${alt.rxcui}:${index}`),
      isRecommended: false,
      actions: [
        {
          type: 'delete',
          description: `Remove draft ${originalDrug} order`,
          resourceId: deleteRef,
        },
        {
          type: 'create',
          description: `Create draft ${alt.display} order`,
          resource,
        },
      ],
    };
  });
}

/** Alias of `buildCdsHooksOrderSelectResponse` for `order-sign` hook invocations. */
export const buildCdsHooksOrderSignResponse = buildCdsHooksOrderSelectResponse;
