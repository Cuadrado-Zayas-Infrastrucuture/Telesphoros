import { parseDiscreteGenotypeCall, sha256Hex } from '../call-parser';
import {
  MAX_INGESTION_BYTES,
  PGX_INGESTION_SCHEMA_VERSION,
  pgxCanonicalIngestionResultSchema,
  type ParseOptions,
  type PgxAuditAttachment,
  type PgxCanonicalFinding,
  type PgxCanonicalIngestionResult,
  type PgxHoldReason,
} from '../contracts';
import { finishIngestion } from '../finish-ingestion';
import { genomeVersionsIn, isSameGene, isSameText, namesOtherGene, pharmVarVersionsIn, readExactCopyNumber } from '../lab-values';
import { ALLOWLISTED_OBSERVATION_LOINC_CODES, FHIR_GENOMICS_PROFILE_BASE, HGNC_SYSTEM, LOINC_SYSTEM, PGX_LOINC_CODES, resolveAllowlistedGene } from '../terminology';

type JsonRecord = Record<string, unknown>;

/** For the report and for each result in it: a final report can still carry a result the laboratory has withdrawn. */
const ACCEPTED_STATUSES = new Set(['final', 'amended', 'corrected']);
const KNOWN_FINDING_STATUSES = new Set(['final', 'amended', 'corrected', 'preliminary', 'cancelled', 'entered-in-error']);

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNonBlankString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function extractCodings(codeable: unknown): { system: string | null; code: string | null; display: string | null }[] {
  const obj = asRecord(codeable);
  if (!obj) return [];
  return asArray(obj.coding)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => entry !== null)
    .map((entry) => ({
      system: asNonBlankString(entry.system),
      code: asNonBlankString(entry.code),
      display: asNonBlankString(entry.display),
    }));
}

function findLoincCode(codeable: unknown): string | null {
  for (const coding of extractCodings(codeable)) {
    if (coding.code && (!coding.system || coding.system === LOINC_SYSTEM || coding.system.toLowerCase().includes('loinc'))) {
      return coding.code;
    }
  }
  return null;
}

function extractCodeableText(codeable: unknown): string | null {
  const obj = asRecord(codeable);
  if (!obj) return null;
  const text = asNonBlankString(obj.text);
  if (text) return text;
  for (const coding of extractCodings(codeable)) {
    if (coding.display) return coding.display;
    if (coding.code) return coding.code;
  }
  return null;
}

/** A FHIR copy number is exact only as a whole number with no comparator. */
function extractCopyNumber(component: JsonRecord): number | null {
  const quantity = asRecord(component.valueQuantity);
  const value = component.valueInteger ?? (quantity && quantity.comparator === undefined ? quantity.value : null);
  return typeof value === 'number' ? readExactCopyNumber(String(value)) : null;
}

/** The same call, with or without the gene name in front. */
function isSameGenotype(a: string, b: string): boolean {
  const [callA, callB] = [a, b].map((text) => parseDiscreteGenotypeCall(text).call);
  return callA && callB && 'value' in callA && 'value' in callB ? callA.value === callB.value : isSameText(a, b);
}

function extractNoteTexts(resource: JsonRecord): string[] {
  return asArray(resource.note)
    .map((n) => asNonBlankString(asRecord(n)?.text))
    .filter((t): t is string => t !== null);
}

function extractReferenceId(ref: unknown): string | null {
  const obj = asRecord(ref);
  if (!obj) return null;
  const raw = asNonBlankString(obj.reference);
  if (raw) return raw;
  const identifier = asRecord(obj.identifier);
  return asNonBlankString(identifier?.value);
}

function resolveResourceByRef(ref: string, index: Map<string, JsonRecord>): JsonRecord | null {
  if (index.has(ref)) return index.get(ref) ?? null;
  if (ref.startsWith('#') && index.has(ref.slice(1))) return index.get(ref.slice(1)) ?? null;
  const tail = ref.split('/').pop();
  if (tail && index.has(tail)) return index.get(tail) ?? null;
  return null;
}

/** The same patient: the same reference, or two references to one resource of the payload. */
function isSamePatient(a: string, b: string, index: Map<string, JsonRecord>): boolean {
  const plain = (ref: string) => ref.replace(/^Patient\//, '');
  if (plain(a) === plain(b)) return true;
  const resource = resolveResourceByRef(a, index);
  return resource !== null && resource === resolveResourceByRef(b, index);
}

function buildHoldResult(rawBytes: number, rawSha256: string, receivedAt: string, synthetic: boolean, holdReasons: PgxHoldReason[]): PgxCanonicalIngestionResult {
  return pgxCanonicalIngestionResultSchema.parse({
    schemaVersion: PGX_INGESTION_SCHEMA_VERSION,
    channel: 'fhir-r4-genomics-3.0.0',
    status: 'held',
    holdReasons,
    synthetic,
    clinicalUse: 'not-approved',
    actionable: false,
    provenance: {
      rawPayloadSha256: rawSha256,
      rawPayloadBytes: rawBytes,
      sourceReportId: null,
      placerOrderNumber: null,
      fillerOrderNumber: null,
      laboratoryId: null,
      issuedAt: null,
      receivedAt,
      reportStatus: null,
    },
    patientReference: null,
    assay: {
      provided: false,
      method: null,
      referenceAssembly: null,
      nomenclatureVersion: null,
      limitations: [],
    },
    findings: [],
    auditAttachments: [],
  });
}

/**
 * Deterministic, fail-closed parser for HL7 FHIR R4 Genomics Reporting IG (3.0.0)
 * `Bundle` or `DiagnosticReport` payloads.
 *
 * Converts discrete `Observation` resources into canonical PGx findings while
 * recording any attached PDFs (`DocumentReference` / `presentedForm`) strictly as
 * hash-verified audit attachments. Never guesses missing genes, unallowlisted
 * codes, or ambiguous diplotypes.
 */
export function parseFhirPgxDiagnosticReport(input: string | unknown, options: ParseOptions = {}): PgxCanonicalIngestionResult {
  const receivedAt = options.receivedAt ?? new Date().toISOString();
  const maxBytes = options.maxBytes ?? MAX_INGESTION_BYTES;
  const synthetic = options.synthetic ?? true;

  let rawText: string;
  let parsedJson: unknown;
  if (typeof input === 'string') {
    rawText = input;
    const byteLength = Buffer.byteLength(rawText, 'utf8');
    const rawSha = sha256Hex(rawText);
    if (byteLength > maxBytes) {
      return buildHoldResult(byteLength, rawSha, receivedAt, synthetic, [{ code: 'payload-too-large', message: `FHIR payload exceeds max size of ${maxBytes} bytes.` }]);
    }
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return buildHoldResult(byteLength, rawSha, receivedAt, synthetic, [{ code: 'malformed-payload', message: 'FHIR payload is not valid JSON.' }]);
    }
  } else {
    try {
      rawText = JSON.stringify(input ?? null);
    } catch {
      return buildHoldResult(0, sha256Hex(''), receivedAt, synthetic, [{ code: 'malformed-payload', message: 'FHIR payload could not be serialized.' }]);
    }
    const byteLength = Buffer.byteLength(rawText, 'utf8');
    const rawSha = sha256Hex(rawText);
    if (byteLength > maxBytes) {
      return buildHoldResult(byteLength, rawSha, receivedAt, synthetic, [{ code: 'payload-too-large', message: `FHIR payload exceeds max size of ${maxBytes} bytes.` }]);
    }
    parsedJson = input;
  }

  const rawBytes = Buffer.byteLength(rawText, 'utf8');
  const rawSha = sha256Hex(rawText);
  const root = asRecord(parsedJson);
  if (!root) {
    return buildHoldResult(rawBytes, rawSha, receivedAt, synthetic, [{ code: 'malformed-payload', message: 'FHIR root must be a JSON object.' }]);
  }

  const holdReasons: PgxHoldReason[] = [];
  const resourceIndex = new Map<string, JsonRecord>();
  const documentReferences: JsonRecord[] = [];
  const observations = new Set<JsonRecord>();
  let report: JsonRecord | null = null;
  let reportCount = 0;

  const indexResource = (res: JsonRecord, fullUrl?: string | null) => {
    const rt = asNonBlankString(res.resourceType);
    const id = asNonBlankString(res.id);
    if (fullUrl) resourceIndex.set(fullUrl, res);
    if (rt && id) {
      resourceIndex.set(`${rt}/${id}`, res);
      resourceIndex.set(id, res);
    }
    if (rt === 'DocumentReference') {
      documentReferences.push(res);
    }
    for (const observation of [res, ...asArray(res.contained).map((inner) => asRecord(inner))]) {
      if (observation?.resourceType === 'Observation') observations.add(observation);
    }
  };

  if (root.resourceType === 'Bundle') {
    for (const rawEntry of asArray(root.entry)) {
      const entry = asRecord(rawEntry);
      const resource = asRecord(entry?.resource);
      if (!resource) continue;
      indexResource(resource, asNonBlankString(entry?.fullUrl));
      if (resource.resourceType === 'DiagnosticReport') {
        reportCount += 1;
        report ??= resource;
      }
    }
  } else if (root.resourceType === 'DiagnosticReport') {
    report = root;
    indexResource(root);
    for (const contained of asArray(root.contained)) {
      const res = asRecord(contained);
      if (res) indexResource(res);
    }
  } else {
    return buildHoldResult(rawBytes, rawSha, receivedAt, synthetic, [{ code: 'malformed-payload', message: 'Expected FHIR Bundle or DiagnosticReport resource.' }]);
  }

  if (!report) {
    return buildHoldResult(rawBytes, rawSha, receivedAt, synthetic, [{ code: 'missing-provenance', message: 'FHIR Bundle does not contain a DiagnosticReport.' }]);
  }

  if (reportCount > 1) {
    holdReasons.push({
      code: 'malformed-payload',
      message: `FHIR Bundle contains ${reportCount} DiagnosticReports; send each report on its own.`,
      path: 'Bundle.entry',
    });
  }

  const sourceReportId = asNonBlankString(report.id) ?? asNonBlankString(asRecord(asArray(report.identifier)[0])?.value);
  const issuedAt = asNonBlankString(report.issued) ?? asNonBlankString(report.effectiveDateTime);
  const reportStatus = asNonBlankString(report.status);
  const patientReference = extractReferenceId(report.subject);

  const identifiers = asArray(report.identifier)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => entry !== null);
  const placerOrderNumber =
    identifiers
      .find((id) => asNonBlankString(id.system)?.includes('placer'))
      ?.value?.toString()
      .trim() ??
    extractReferenceId(asArray(report.basedOn)[0]) ??
    null;
  const fillerOrderNumber =
    identifiers
      .find((id) => asNonBlankString(id.system)?.includes('filler'))
      ?.value?.toString()
      .trim() ?? sourceReportId;
  const laboratoryId = extractReferenceId(asArray(report.performer)[0]);

  const placerIdentifiers = identifiers.filter((id) => asNonBlankString(id.system)?.includes('placer')).map((id) => asNonBlankString(id.value));
  const orders = placerIdentifiers.length > 0 ? placerIdentifiers : asArray(report.basedOn).map((order) => extractReferenceId(order));
  if (new Set(orders).size > 1) {
    holdReasons.push({
      code: 'malformed-payload',
      message: 'DiagnosticReport answers more than one order; send one report for each order.',
      path: 'DiagnosticReport.basedOn',
    });
  }

  /** Holds a resource that names another patient than the report does. One that names no patient belongs to the report's. */
  const isOtherPatients = (resource: JsonRecord, ref: string): boolean => {
    const subject = extractReferenceId(resource.subject);
    if (!subject || !patientReference || isSamePatient(subject, patientReference, resourceIndex)) return false;
    holdReasons.push({ code: 'malformed-payload', message: `"${ref}" belongs to another patient than the DiagnosticReport.`, path: ref });
    return true;
  };

  const profiles = asArray(asRecord(report.meta)?.profile)
    .map((p) => asNonBlankString(p))
    .filter((p): p is string => p !== null);
  const fhirProfile = profiles.find((p) => p.startsWith(FHIR_GENOMICS_PROFILE_BASE)) ?? profiles[0];

  if (!sourceReportId || !issuedAt || !patientReference) {
    holdReasons.push({
      code: 'missing-provenance',
      message: 'DiagnosticReport requires id/identifier, issued timestamp, and subject patient reference.',
      path: 'DiagnosticReport',
    });
  }

  if (!reportStatus || !ACCEPTED_STATUSES.has(reportStatus)) {
    holdReasons.push({
      code: 'unsupported-report-status',
      message: `DiagnosticReport status "${reportStatus ?? 'missing'}" is not final/amended/corrected.`,
      path: 'DiagnosticReport.status',
    });
  }

  const reportLoinc = findLoincCode(report.code);
  if (reportLoinc !== PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT.code) {
    holdReasons.push({
      code: 'unrecognized-loinc-code',
      message: `DiagnosticReport.code must include LOINC ${PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT.code} (got "${reportLoinc ?? 'missing'}").`,
      path: 'DiagnosticReport.code',
    });
  }

  // Gather audit attachments from DiagnosticReport.presentedForm and DocumentReference resources.
  const auditAttachments: PgxAuditAttachment[] = [];
  /** The bytes of a PDF. One sent only as a link, or with no readable data, holds: nobody could check it later. */
  const readPdf = (att: JsonRecord, path: string): Buffer | null => {
    const decoded = Buffer.from(asNonBlankString(att.data) ?? '', 'base64');
    if (decoded.byteLength > 0) return decoded;
    holdReasons.push({ code: 'malformed-payload', message: 'An attached PDF has no content in the message; send the file itself, not a link.', path });
    return null;
  };
  asArray(report.presentedForm).forEach((rawAtt, idx) => {
    const att = asRecord(rawAtt);
    if (!att) return;
    if (asNonBlankString(att.contentType)?.toLowerCase() !== 'application/pdf') return;
    const decoded = readPdf(att, `DiagnosticReport.presentedForm[${idx}]`);
    if (!decoded) return;
    auditAttachments.push({
      contentType: 'application/pdf',
      title: asNonBlankString(att.title) ?? `DiagnosticReport presentedForm #${idx + 1}`,
      sha256: sha256Hex(decoded),
      sizeBytes: decoded.byteLength,
      sourceRef: `DiagnosticReport/${sourceReportId ?? 'unknown'}/presentedForm/${idx}`,
    });
  });

  for (const docRef of documentReferences) {
    const docId = asNonBlankString(docRef.id) ?? 'doc';
    if (isOtherPatients(docRef, `DocumentReference/${docId}`)) continue;
    for (const contentEntry of asArray(docRef.content)) {
      const att = asRecord(asRecord(contentEntry)?.attachment);
      if (!att) continue;
      if (asNonBlankString(att.contentType)?.toLowerCase() !== 'application/pdf') continue;
      const decoded = readPdf(att, `DocumentReference/${docId}`);
      if (!decoded) continue;
      auditAttachments.push({
        contentType: 'application/pdf',
        title: asNonBlankString(att.title) ?? asNonBlankString(docRef.description) ?? `DocumentReference/${docId}`,
        sha256: sha256Hex(decoded),
        sizeBytes: decoded.byteLength,
        sourceRef: `DocumentReference/${docId}`,
      });
    }
  }

  // Walk DiagnosticReport.result Observations (and expand 81247-9 master panel hasMember references).
  const visitedObs = new Set<string>();
  const leafObservations: { ref: string; resource: JsonRecord }[] = [];

  const readStatus = (obs: JsonRecord, ref: string): PgxCanonicalFinding['status'] => {
    const raw = asNonBlankString(obs.status);
    const status = raw !== null && KNOWN_FINDING_STATUSES.has(raw) ? (raw as PgxCanonicalFinding['status']) : 'unknown';
    if (!ACCEPTED_STATUSES.has(status)) {
      holdReasons.push({
        code: 'unsupported-report-status',
        message: `Observation status "${status}" is not final/amended/corrected.`,
        path: ref,
      });
    }
    return status;
  };

  const enqueueObservation = (ref: string) => {
    if (visitedObs.has(ref)) return;
    visitedObs.add(ref);
    const obs = resolveResourceByRef(ref, resourceIndex);
    if (!obs || obs.resourceType !== 'Observation') {
      holdReasons.push({
        code: 'malformed-payload',
        message: `Referenced Observation "${ref}" could not be resolved in payload.`,
        path: `DiagnosticReport.result[${ref}]`,
      });
      return;
    }
    observations.delete(obs);
    if (isOtherPatients(obs, ref)) return;
    const loinc = findLoincCode(obs.code);
    const members = asArray(obs.hasMember);
    if (loinc === PGX_LOINC_CODES.MASTER_GENETIC_PANEL.code && members.length > 0) {
      readStatus(obs, ref); // a withdrawn panel withdraws the results under it
      enqueueAll(members, `${ref}.hasMember`);
      return;
    }
    leafObservations.push({ ref, resource: obs });
  };

  const enqueueAll = (entries: unknown[], path: string) => {
    entries.forEach((entry, i) => {
      const ref = extractReferenceId(entry);
      if (ref) enqueueObservation(ref);
      else holdReasons.push({ code: 'malformed-payload', message: 'A listed result has no reference to its Observation.', path: `${path}[${i}]` });
    });
  };

  enqueueAll(asArray(report.result), 'DiagnosticReport.result');

  // What is left was never read. Without this a report could look complete with a gene missing.
  for (const unlisted of observations) {
    const ref = `Observation/${asNonBlankString(unlisted.id) ?? 'unknown'}`;
    holdReasons.push({ code: 'malformed-payload', message: `"${ref}" is in the payload, but the report does not list it as a result.`, path: ref });
  }

  const assayLimitations: string[] = [...extractNoteTexts(report)];
  let assayMethod: string | null = null;
  /** Methods named by single results. They count only when the report itself names none. */
  const resultMethods: string[] = [];

  const findings: PgxCanonicalFinding[] = [];
  const findingsByGene = new Map<string, PgxCanonicalFinding>();

  for (const { ref, resource: obs } of leafObservations) {
    const obsId = asNonBlankString(obs.id) ?? ref;
    const obsLoinc = findLoincCode(obs.code);
    if (!obsLoinc || !ALLOWLISTED_OBSERVATION_LOINC_CODES.has(obsLoinc)) {
      holdReasons.push({
        code: 'unrecognized-loinc-code',
        message: `Observation "${obsId}" carries unallowlisted LOINC code "${obsLoinc ?? 'missing'}".`,
        path: ref,
      });
      continue;
    }

    if (obsLoinc === PGX_LOINC_CODES.ASSAY_METHOD.code) {
      if (!ACCEPTED_STATUSES.has(readStatus(obs, ref))) continue; // a withdrawn method is not stored
      const val = asNonBlankString(obs.valueString) ?? extractCodeableText(obs.valueCodeableConcept);
      if (assayMethod && val && !isSameText(assayMethod, val)) {
        holdReasons.push({ code: 'conflicting-target-calls', message: 'The report states two different assay methods.', path: ref });
      }
      assayMethod ??= val;
      for (const note of extractNoteTexts(obs)) assayLimitations.push(note);
      continue;
    }

    const obsMethod = extractCodeableText(obs.method);
    if (obsMethod) resultMethods.push(obsMethod);

    // Extract gene studied (48018-6) and other components.
    const components = asArray(obs.component)
      .map((c) => asRecord(c))
      .filter((c): c is JsonRecord => c !== null);

    let rawGeneToken: string | null = null;
    let componentDiplotype: string | null = null;
    let componentPhenotype: string | null = null;
    let componentCopyNumber: number | null = null;
    let componentVariantHgvs: string | null = null;
    let genesDisagree = false;
    const geneNames: string[] = [];
    const genotypeTexts: string[] = [];
    let variantsDisagree = false;

    const holdTwoValues = (what: string) => holdReasons.push({ code: 'conflicting-target-calls', message: `Observation "${obsId}" states two different ${what}.`, path: ref });
    /** Keeps the first value. A second one that differs holds the report, so the order they arrive in never decides. */
    const keepFirst = (first: string | null, next: string | null, same: (a: string, b: string) => boolean, onDifferent: () => void): string | null => {
      if (first && next && !same(first, next)) onDifferent();
      return first ?? next;
    };

    for (const comp of components) {
      const compLoinc = findLoincCode(comp.code);
      if (!compLoinc) {
        holdReasons.push({
          code: 'unrecognized-loinc-code',
          message: `Observation "${obsId}" has a component without a LOINC code.`,
          path: `${ref}.component`,
        });
        continue;
      }
      if (!ALLOWLISTED_OBSERVATION_LOINC_CODES.has(compLoinc)) {
        holdReasons.push({
          code: 'unrecognized-loinc-code',
          message: `Observation "${obsId}" component carries unallowlisted LOINC code "${compLoinc}".`,
          path: `${ref}.component`,
        });
        continue;
      }

      if (compLoinc === PGX_LOINC_CODES.GENE_STUDIED.code) {
        const codings = extractCodings(comp.valueCodeableConcept);
        const hgncCoding = codings.find((c) => c.system === HGNC_SYSTEM || c.code?.startsWith('HGNC:'));
        for (const coding of codings) {
          if (coding.code?.startsWith('HGNC:') && hgncCoding?.code && !isSameGene(coding.code, hgncCoding.code)) genesDisagree = true;
          if (coding.display) geneNames.push(coding.display);
        }
        const geneText = asNonBlankString(asRecord(comp.valueCodeableConcept)?.text);
        if (geneText) geneNames.push(geneText);
        const gene = hgncCoding?.code ?? hgncCoding?.display ?? extractCodeableText(comp.valueCodeableConcept) ?? asNonBlankString(comp.valueString);
        rawGeneToken = keepFirst(rawGeneToken, gene, isSameGene, () => {
          genesDisagree = true;
        });
      } else if (compLoinc === PGX_LOINC_CODES.GENOTYPE_DISPLAY.code) {
        const genotype = extractCodeableText(comp.valueCodeableConcept) ?? asNonBlankString(comp.valueString);
        if (genotype) genotypeTexts.push(genotype);
        componentDiplotype = keepFirst(componentDiplotype, genotype, isSameGenotype, () => holdTwoValues('genotypes'));
      } else if (compLoinc === PGX_LOINC_CODES.METABOLIZER_PHENOTYPE.code) {
        const phenotype = extractCodeableText(comp.valueCodeableConcept) ?? asNonBlankString(comp.valueString);
        componentPhenotype = keepFirst(componentPhenotype, phenotype, isSameText, () => holdTwoValues('phenotypes'));
      } else if (compLoinc === PGX_LOINC_CODES.COPY_NUMBER.code) {
        const copies = extractCopyNumber(comp);
        if (copies === null) {
          holdReasons.push({
            code: 'ambiguous-or-unresolved-call',
            message: `Observation "${obsId}" has a copy number that is not an exact count from 0 to 20.`,
            path: `${ref}.component`,
          });
        } else if (componentCopyNumber !== null && componentCopyNumber !== copies) {
          holdTwoValues('copy numbers');
        } else {
          componentCopyNumber = copies;
        }
      } else if (compLoinc === PGX_LOINC_CODES.GENOMIC_DNA_CHANGE.code) {
        const variant = extractCodeableText(comp.valueCodeableConcept) ?? asNonBlankString(comp.valueString);
        componentVariantHgvs = keepFirst(componentVariantHgvs, variant, isSameText, () => {
          variantsDisagree = true;
        });
      } else if (compLoinc === PGX_LOINC_CODES.ASSAY_METHOD.code) {
        const method = extractCodeableText(comp.valueCodeableConcept) ?? asNonBlankString(comp.valueString);
        if (method) resultMethods.push(method);
      }
    }

    if (!rawGeneToken) {
      holdReasons.push({
        code: 'missing-gene-identifier',
        message: `Observation "${obsId}" is missing a 48018-6 (HGNC) gene studied component.`,
        path: ref,
      });
      continue;
    }

    if (genesDisagree) {
      holdTwoValues('genes');
      continue; // the result belongs to neither gene until the laboratory says which
    }

    const resolvedGene = resolveAllowlistedGene(rawGeneToken);
    if (!resolvedGene) {
      holdReasons.push({
        code: 'unrecognized-gene',
        message: `Observation "${obsId}" references unallowlisted gene "${rawGeneToken}".`,
        path: ref,
      });
      continue;
    }

    const obsNotes = extractNoteTexts(obs);

    const topLevelValue = extractCodeableText(obs.valueCodeableConcept) ?? asNonBlankString(obs.valueString);
    const ownDiplotype = obsLoinc === PGX_LOINC_CODES.GENOTYPE_DISPLAY.code ? topLevelValue : null;
    const ownPhenotype = obsLoinc === PGX_LOINC_CODES.METABOLIZER_PHENOTYPE.code ? topLevelValue : null;
    if (ownDiplotype) genotypeTexts.push(ownDiplotype);
    if ([...geneNames, ...genotypeTexts, componentPhenotype, ownPhenotype].some((text) => text && namesOtherGene(text, resolvedGene.symbol))) {
      holdTwoValues('genes');
      continue; // the result belongs to neither gene until the laboratory says which
    }

    const obsStatus = readStatus(obs, ref);

    const diplotypeText = keepFirst(componentDiplotype, ownDiplotype, isSameGenotype, () => holdTwoValues('genotypes'));
    const phenotypeText = keepFirst(componentPhenotype, ownPhenotype, isSameText, () => holdTwoValues('phenotypes'));

    let analyticalState: PgxCanonicalFinding['analyticalState'] = 'no-call';
    let reportedCall: PgxCanonicalFinding['reportedCall'] = null;
    let copyNumber = componentCopyNumber;

    if (diplotypeText) {
      const parsed = parseDiscreteGenotypeCall(diplotypeText, componentCopyNumber);
      analyticalState = parsed.analyticalState;
      reportedCall = parsed.call;
      copyNumber = parsed.inferredCopyNumber;
      if (parsed.invalidFormat) {
        holdReasons.push({
          code: 'invalid-diplotype-format',
          message: `Gene ${resolvedGene.symbol} has unrecognized genotype format "${diplotypeText}".`,
          path: ref,
        });
      } else if (parsed.analyticalState === 'ambiguous' || parsed.analyticalState === 'no-call') {
        holdReasons.push({
          code: 'ambiguous-or-unresolved-call',
          message: `Gene ${resolvedGene.symbol} has ${parsed.analyticalState} call "${diplotypeText}".`,
          path: ref,
        });
      } else if (parsed.contradictsCopyNumber) {
        holdReasons.push({
          code: 'conflicting-target-calls',
          message: `Gene ${resolvedGene.symbol} has a copy number that differs from the copies in its genotype.`,
          path: ref,
        });
      }
    } else if (componentVariantHgvs) {
      if (variantsDisagree) holdTwoValues('variants');
      analyticalState = 'resolved';
      reportedCall = { kind: 'variant', originalText: componentVariantHgvs, hgvs: componentVariantHgvs };
    } else if (componentCopyNumber !== null) {
      analyticalState = 'resolved';
      reportedCall = { kind: 'copy-number', originalText: `CN=${componentCopyNumber}`, copyNumber: componentCopyNumber };
    } else {
      holdReasons.push({
        code: 'ambiguous-or-unresolved-call',
        message: `Observation "${obsId}" for ${resolvedGene.symbol} has no discrete genotype/variant/copy-number value.`,
        path: ref,
      });
    }

    const finding: PgxCanonicalFinding = {
      findingId: obsId,
      gene: resolvedGene.symbol,
      hgncId: resolvedGene.hgncId,
      loincCode: obsLoinc,
      status: obsStatus,
      analyticalState,
      reportedCall,
      labPhenotype: phenotypeText,
      labActivityScore: null,
      copyNumber,
      limitations: obsNotes,
      sourceObservationRef: ref,
    };

    const existing = findingsByGene.get(resolvedGene.symbol);
    if (existing) {
      const existingText = existing.reportedCall?.originalText ?? null;
      const newText = finding.reportedCall?.originalText ?? null;
      if (existingText !== newText || existing.copyNumber !== finding.copyNumber) {
        holdReasons.push({
          code: 'conflicting-target-calls',
          message: `Conflicting calls for ${resolvedGene.symbol}: "${existingText ?? 'none'}" vs "${newText ?? 'none'}".`,
          path: ref,
        });
      } else if (existing.labPhenotype && phenotypeText && !isSameText(existing.labPhenotype, phenotypeText)) {
        holdReasons.push({ code: 'conflicting-target-calls', message: `Conflicting phenotypes for ${resolvedGene.symbol}.`, path: ref });
      }
    } else {
      findingsByGene.set(resolvedGene.symbol, finding);
    }
    findings.push(finding);
  }

  if (findings.length === 0) {
    holdReasons.push({
      code: 'no-pgx-findings',
      message: 'DiagnosticReport contained no valid PGx findings.',
      path: 'DiagnosticReport.result',
    });
  }

  if (!assayMethod && resultMethods.some((method) => !isSameText(method, resultMethods[0]!))) {
    holdReasons.push({
      code: 'conflicting-target-calls',
      message: `The results name different assay methods; send one ${PGX_LOINC_CODES.ASSAY_METHOD.code} result that describes the whole assay.`,
      path: 'DiagnosticReport.result',
    });
  }
  assayMethod ??= resultMethods[0] ?? null;

  const dedupLimitations = Array.from(new Set([...assayLimitations, ...findings.flatMap((f) => f.limitations)]));
  const genomeVersions = genomeVersionsIn(dedupLimitations);
  const referenceAssembly = genomeVersions[0] ?? null;
  if (genomeVersions.length > 1) {
    holdReasons.push({
      code: 'conflicting-target-calls',
      message: `Report notes name two genome versions: ${genomeVersions.join(' and ')}.`,
      path: 'DiagnosticReport.note',
    });
  }
  const pharmVarVersions = pharmVarVersionsIn(dedupLimitations);
  const nomenclatureVersion = pharmVarVersions[0] ?? null;
  if (pharmVarVersions.length > 1) {
    holdReasons.push({
      code: 'conflicting-target-calls',
      message: `Report notes name different PharmVar versions: ${pharmVarVersions.join(' and ')}.`,
      path: 'DiagnosticReport.note',
    });
  }
  if (dedupLimitations.length === 0) {
    holdReasons.push({
      code: 'missing-assay-limitations',
      message: 'Report is missing assay limitation notes required for deterministic clinical review.',
      path: 'DiagnosticReport.note',
    });
  }

  return finishIngestion({
    schemaVersion: PGX_INGESTION_SCHEMA_VERSION,
    channel: 'fhir-r4-genomics-3.0.0',
    status: holdReasons.length === 0 ? 'ready' : 'held',
    holdReasons,
    synthetic,
    clinicalUse: 'not-approved',
    actionable: false,
    provenance: {
      rawPayloadSha256: rawSha,
      rawPayloadBytes: rawBytes,
      sourceReportId,
      placerOrderNumber,
      fillerOrderNumber,
      laboratoryId,
      issuedAt,
      receivedAt,
      reportStatus,
      ...(fhirProfile ? { fhirProfile } : {}),
    },
    patientReference,
    assay: {
      provided: dedupLimitations.length > 0 || assayMethod !== null,
      method: assayMethod,
      referenceAssembly,
      nomenclatureVersion,
      limitations: dedupLimitations,
    },
    findings,
    auditAttachments,
  });
}
