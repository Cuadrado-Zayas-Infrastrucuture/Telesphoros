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
import { ALLOWLISTED_OBSERVATION_LOINC_CODES, PGX_LOINC_CODES, resolveAllowlistedGene } from '../terminology';
import { unescapeHl7Value } from './order-builder';

const OBR_STATUS_MAP: Record<string, PgxCanonicalFinding['status']> = {
  F: 'final',
  C: 'corrected',
  A: 'amended',
  P: 'preliminary',
  X: 'cancelled',
};

/** For OBR-25 and for each OBX-11: a final report can still carry a result the laboratory has withdrawn. */
const ACCEPTED_STATUSES = new Set(['F', 'C', 'A']);

function buildHl7Hold(
  rawBytes: number,
  rawSha256: string,
  receivedAt: string,
  synthetic: boolean,
  holdReasons: PgxHoldReason[],
  placerOrderNumber: string | null = null,
): PgxCanonicalIngestionResult {
  return pgxCanonicalIngestionResultSchema.parse({
    schemaVersion: PGX_INGESTION_SCHEMA_VERSION,
    channel: 'hl7-v2-oru-r01',
    status: 'held',
    holdReasons,
    synthetic,
    clinicalUse: 'not-approved',
    actionable: false,
    provenance: {
      rawPayloadSha256: rawSha256,
      rawPayloadBytes: rawBytes,
      sourceReportId: null,
      placerOrderNumber,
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

function component(field: string | undefined, index: number): string {
  if (!field) return '';
  const parts = field.split('^');
  return unescapeHl7Value((parts[index] ?? '').trim());
}

interface SubGroup {
  subId: string;
  geneToken: string | null;
  diplotypeText: string | null;
  phenotypeText: string | null;
  copyNumber: number | null;
  variantHgvs: string | null;
  /** Two segments of the group name different genes. */
  genesDisagree: boolean;
  /** Gene names sent beside the gene id. */
  geneNames: string[];
  /** Two segments of the group state different variants. */
  variantsDisagree: boolean;
  status: PgxCanonicalFinding['status'];
  /** Some segment of the group is not final, amended or corrected. */
  withdrawn: boolean;
  notes: string[];
  firstSetId: string;
}

/** The code the laboratory sent the stored value under, in the order the value is chosen. A group with no value keeps its phenotype or gene code. */
function valueCodeOf(group: SubGroup): string {
  if (group.diplotypeText) return PGX_LOINC_CODES.GENOTYPE_DISPLAY.code;
  if (group.variantHgvs) return PGX_LOINC_CODES.GENOMIC_DNA_CHANGE.code;
  if (group.copyNumber !== null) return PGX_LOINC_CODES.COPY_NUMBER.code;
  return group.phenotypeText ? PGX_LOINC_CODES.METABOLIZER_PHENOTYPE.code : PGX_LOINC_CODES.GENE_STUDIED.code;
}

/**
 * Deterministic, fail-closed parser for HL7 v2.5.1 `ORU^R01` laboratory result
 * messages containing discrete LOINC-coded PGx `OBX` segments (grouped by `OBX-4`
 * Sub-ID) and optional `OBX-2=ED` PDF audit attachments.
 *
 * Per ADR 0002, any unallowlisted `OBX` code, missing required segment,
 * unrecognized gene, conflicting call, or missing assay limitation ends in a
 * coded `held` result rather than guessing.
 */
export function parseHl7OruR01(rawMessage: string, options: ParseOptions = {}): PgxCanonicalIngestionResult {
  const receivedAt = options.receivedAt ?? new Date().toISOString();
  const maxBytes = options.maxBytes ?? MAX_INGESTION_BYTES;
  const synthetic = options.synthetic ?? true;

  if (typeof rawMessage !== 'string') {
    return buildHl7Hold(0, sha256Hex(''), receivedAt, synthetic, [{ code: 'malformed-payload', message: 'HL7 v2 payload must be a string.' }]);
  }

  const rawBytes = Buffer.byteLength(rawMessage, 'utf8');
  const rawSha = sha256Hex(rawMessage);
  if (rawBytes === 0) {
    return buildHl7Hold(0, rawSha, receivedAt, synthetic, [{ code: 'malformed-payload', message: 'HL7 v2 payload is empty.' }]);
  }
  if (rawBytes > maxBytes) {
    return buildHl7Hold(rawBytes, rawSha, receivedAt, synthetic, [{ code: 'payload-too-large', message: `HL7 v2 payload exceeds max size of ${maxBytes} bytes.` }]);
  }

  const lines = rawMessage
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const mshLine = lines[0];
  if (!mshLine || !mshLine.startsWith('MSH|')) {
    return buildHl7Hold(rawBytes, rawSha, receivedAt, synthetic, [{ code: 'missing-required-segment', message: 'HL7 v2 message must begin with an MSH| segment.' }]);
  }

  const mshFields = mshLine.split('|');
  const encodingChars = mshFields[1] ?? '';
  if (encodingChars !== '^~\\&') {
    return buildHl7Hold(rawBytes, rawSha, receivedAt, synthetic, [
      { code: 'malformed-payload', message: `Unsupported HL7 encoding characters "${encodingChars}" (expected "^~\\&").` },
    ]);
  }

  // Nothing in a later segment says which patient or message it belongs to, so a mixed payload stores no result at all.
  const segments = lines.map((line) => line.split('|'));
  const patients = new Set(segments.filter((fields) => fields[0] === 'PID').map((fields) => component(fields[3], 0)));
  if (segments.filter((fields) => fields[0] === 'MSH').length > 1 || patients.size > 1) {
    const firstOrder = component(segments.find((fields) => fields[0] === 'OBR')?.[2], 0) || null; // shows the hold on that order
    const reason = { code: 'malformed-payload', message: 'HL7 v2 payload holds more than one message or patient; send each on its own.', path: 'PID-3' } as const;
    return buildHl7Hold(rawBytes, rawSha, receivedAt, synthetic, [reason], firstOrder);
  }

  const holdReasons: PgxHoldReason[] = [];
  const laboratoryId = component(mshFields[2], 0) || component(mshFields[3], 0) || null;
  const msgDateTime = (mshFields[6] ?? '').trim() || null;
  const msgTypeCode = component(mshFields[8], 0);
  const msgTrigger = component(mshFields[8], 1);
  const hl7MessageControlId = (mshFields[9] ?? '').trim() || null;
  const hl7Version = component(mshFields[11], 0) || null;

  if (msgTypeCode !== 'ORU' || msgTrigger !== 'R01') {
    holdReasons.push({
      code: 'unsupported-hl7-message-type',
      message: `Expected ORU^R01 message type, got "${mshFields[8] ?? 'missing'}".`,
      path: 'MSH-9',
    });
  }

  if (!hl7MessageControlId) {
    holdReasons.push({
      code: 'missing-provenance',
      message: 'MSH-10 message control ID is required.',
      path: 'MSH-10',
    });
  }

  let patientReference: string | null = null;
  let hasPid = false;
  let hasObr = false;
  let placerOrderNumber: string | null = null;
  let fillerOrderNumber: string | null = null;
  let issuedAt: string | null = msgDateTime;
  let observedAt: string | null = null;
  let obrStatusRaw: string | null = null;
  let assayMethod: string | null = null;
  const reportLimitations: string[] = [];
  const auditAttachments: PgxAuditAttachment[] = [];

  const groups = new Map<string, SubGroup>();
  let lastSubId: string | null = null;

  const getOrCreateGroup = (subId: string, setId: string): SubGroup => {
    let group = groups.get(subId);
    if (!group) {
      group = {
        subId,
        geneToken: null,
        diplotypeText: null,
        phenotypeText: null,
        copyNumber: null,
        variantHgvs: null,
        genesDisagree: false,
        geneNames: [],
        variantsDisagree: false,
        status: 'final',
        withdrawn: false,
        notes: [],
        firstSetId: setId,
      };
      groups.set(subId, group);
    }
    return group;
  };

  for (let i = 1; i < lines.length; i += 1) {
    const fields = lines[i].split('|');
    const seg = fields[0];

    if (seg === 'PID') {
      hasPid = true;
      const pid3 = component(fields[3], 0);
      if (pid3) patientReference = pid3;
      continue;
    }

    if (seg === 'OBR') {
      hasObr = true;
      const placer = component(fields[2], 0) || null;
      const filler = component(fields[3], 0) || null;
      if ((placer && placerOrderNumber && placer !== placerOrderNumber) || (filler && fillerOrderNumber && filler !== fillerOrderNumber)) {
        holdReasons.push({
          code: 'malformed-payload',
          message: 'HL7 v2 message holds results of more than one order; send each order on its own.',
          path: `OBR[${i}]`,
        });
      }
      placerOrderNumber ??= placer;
      fillerOrderNumber ??= filler;
      const obrObsTime = (fields[22] ?? fields[7] ?? '').trim();
      if (obrObsTime) issuedAt = obrObsTime;
      observedAt = (fields[7] ?? '').trim() || observedAt;
      obrStatusRaw = (fields[25] ?? '').trim() || null;
      if (!obrStatusRaw || !ACCEPTED_STATUSES.has(obrStatusRaw)) {
        holdReasons.push({
          code: 'unsupported-report-status',
          message: `OBR-25 result status "${obrStatusRaw ?? 'missing'}" is not F/C/A.`,
          path: `OBR[${i}]-25`,
        });
      }
      continue;
    }

    if (seg === 'NTE') {
      const noteText = unescapeHl7Value((fields[3] ?? '').trim());
      if (noteText) {
        if (lastSubId && groups.has(lastSubId)) {
          groups.get(lastSubId)?.notes.push(noteText);
        } else {
          reportLimitations.push(noteText);
        }
      }
      continue;
    }

    if (seg === 'OBX') {
      const setId = (fields[1] ?? String(i)).trim();
      const valueType = (fields[2] ?? '').trim().toUpperCase();
      const obxLoinc = component(fields[3], 0);
      const subId = (fields[4] ?? '').trim() || `obx-${setId}`;
      const rawVal = (fields[5] ?? '').trim();
      const obxStatusRaw = ((fields[11] ?? '').trim() || obrStatusRaw || 'F').toUpperCase(); // empty and absent both take the report's status
      const obxStatus = OBR_STATUS_MAP[obxStatusRaw] ?? 'unknown';

      // Encapsulated Data (PDF audit attachment) — stored by SHA-256 only, never parsed for genotypes.
      if (valueType === 'ED') {
        const edParts = rawVal.split('^');
        const dataType = (edParts[1] ?? '').toLowerCase();
        const dataSubtype = (edParts[2] ?? '').toLowerCase();
        const encoding = (edParts[3] ?? '').toLowerCase();
        const data = (edParts[4] ?? '').trim();
        const decoded = Buffer.from(data, 'base64');
        if ((dataType === 'application' || dataType === 'ap') && dataSubtype === 'pdf' && encoding === 'base64' && decoded.byteLength > 0) {
          auditAttachments.push({
            contentType: 'application/pdf',
            title: component(fields[3], 1) || `HL7 OBX-${setId} PDF`,
            sha256: sha256Hex(decoded),
            sizeBytes: decoded.byteLength,
            sourceRef: `OBX[${setId}]`,
          });
        } else {
          holdReasons.push({
            code: 'malformed-payload',
            message: `OBX[${setId}] ED attachment must be base64 application/pdf.`,
            path: `OBX[${setId}]-5`,
          });
        }
        lastSubId = null;
        continue;
      }

      if (!obxLoinc || !ALLOWLISTED_OBSERVATION_LOINC_CODES.has(obxLoinc)) {
        holdReasons.push({
          code: 'unallowlisted-obx-code',
          message: `OBX[${setId}] carries unallowlisted LOINC code "${obxLoinc || 'missing'}".`,
          path: `OBX[${setId}]-3`,
        });
        continue;
      }

      if (obxLoinc === PGX_LOINC_CODES.ASSAY_METHOD.code) {
        const methodText = component(rawVal, 1) || component(rawVal, 0);
        if (!ACCEPTED_STATUSES.has(obxStatusRaw)) {
          holdReasons.push({
            code: 'unsupported-report-status',
            message: `OBX[${setId}]-11 method status "${obxStatus}" is not final/amended/corrected.`,
            path: `OBX[${setId}]-11`,
          });
        } else if (assayMethod && methodText && !isSameText(assayMethod, methodText)) {
          holdReasons.push({ code: 'conflicting-target-calls', message: 'The message states two different assay methods.', path: `OBX[${setId}]-5` });
        } else assayMethod ||= methodText || null;
        lastSubId = null;
        continue;
      }

      const group = getOrCreateGroup(subId, setId);
      if (!ACCEPTED_STATUSES.has(obxStatusRaw)) {
        holdReasons.push({
          code: 'unsupported-report-status',
          message: `OBX[${setId}]-11 result status "${obxStatus}" is not final/amended/corrected.`,
          path: `OBX[${setId}]-11`,
        });
        group.withdrawn = true;
        group.status = obxStatus;
      } else if (!group.withdrawn) {
        group.status = obxStatus; // a later final segment never hides a withdrawn one
      }
      lastSubId = subId;

      // The group keeps the first value. A second one that differs holds the report, so the order they arrive in never decides.
      const holdTwoValues = (what: string) =>
        holdReasons.push({ code: 'conflicting-target-calls', message: `OBX group "${subId}" states two different ${what}.`, path: `OBX[${setId}]-5` });

      if (obxLoinc === PGX_LOINC_CODES.GENE_STUDIED.code) {
        const gene = component(rawVal, 0) || component(rawVal, 1) || null;
        if (group.geneToken && gene && !isSameGene(group.geneToken, gene)) group.genesDisagree = true;
        group.geneToken ??= gene;
        group.geneNames.push(...[component(rawVal, 1), component(rawVal, 4)].filter((name) => name.length > 0)); // CWE.2 and CWE.5
      } else if (obxLoinc === PGX_LOINC_CODES.GENOTYPE_DISPLAY.code) {
        const val = component(rawVal, 1) || component(rawVal, 0);
        if (group.diplotypeText && val && group.diplotypeText !== val) {
          holdReasons.push({
            code: 'conflicting-target-calls',
            message: `Conflicting diplotype OBX values in Sub-ID "${subId}": "${group.diplotypeText}" vs "${val}".`,
            path: `OBX[${setId}]-5`,
          });
        } else if (val) {
          group.diplotypeText = val;
        }
      } else if (obxLoinc === PGX_LOINC_CODES.METABOLIZER_PHENOTYPE.code) {
        const phenotype = component(rawVal, 1) || component(rawVal, 0) || null;
        if (group.phenotypeText && phenotype && !isSameText(group.phenotypeText, phenotype)) holdTwoValues('phenotypes');
        group.phenotypeText ??= phenotype;
      } else if (obxLoinc === PGX_LOINC_CODES.COPY_NUMBER.code) {
        const copies = readExactCopyNumber(component(rawVal, 0));
        if (copies === null) {
          holdReasons.push({
            code: 'ambiguous-or-unresolved-call',
            message: `OBX[${setId}] copy number is not an exact count from 0 to 20.`,
            path: `OBX[${setId}]-5`,
          });
        } else if (group.copyNumber !== null && group.copyNumber !== copies) {
          holdTwoValues('copy numbers');
        } else {
          group.copyNumber = copies;
        }
      } else if (obxLoinc === PGX_LOINC_CODES.GENOMIC_DNA_CHANGE.code) {
        const variant = component(rawVal, 1) || component(rawVal, 0) || null;
        if (group.variantHgvs && variant && !isSameText(group.variantHgvs, variant)) group.variantsDisagree = true;
        group.variantHgvs ??= variant;
      }
    }
  }

  if (!hasPid || !patientReference) {
    holdReasons.push({
      code: 'missing-required-segment',
      message: 'HL7 v2 ORU^R01 requires a PID segment with patient identifier (PID-3).',
      path: 'PID-3',
    });
  }

  if (!hasObr || (!placerOrderNumber && !fillerOrderNumber)) {
    holdReasons.push({
      code: 'missing-required-segment',
      message: 'HL7 v2 ORU^R01 requires an OBR segment with placer or filler order number.',
      path: 'OBR',
    });
  }

  issuedAt ??= observedAt;
  if (!issuedAt) {
    holdReasons.push({
      code: 'missing-provenance',
      message: 'HL7 v2 ORU^R01 requires a report time (OBR-22, MSH-7 or OBR-7).',
      path: 'OBR-22',
    });
  }

  const findings: PgxCanonicalFinding[] = [];
  const findingsByGene = new Map<string, PgxCanonicalFinding>();

  for (const group of groups.values()) {
    if (!group.geneToken) {
      holdReasons.push({
        code: 'missing-gene-identifier',
        message: `OBX group "${group.subId}" is missing a 48018-6 (HGNC) gene segment.`,
        path: `OBX[subId=${group.subId}]`,
      });
      continue;
    }
    if (group.genesDisagree) {
      holdReasons.push({
        code: 'conflicting-target-calls',
        message: `OBX group "${group.subId}" states two different genes.`,
        path: `OBX[subId=${group.subId}]`,
      });
      continue; // the result belongs to neither gene until the laboratory says which
    }
    const resolvedGene = resolveAllowlistedGene(group.geneToken);
    if (!resolvedGene) {
      holdReasons.push({
        code: 'unrecognized-gene',
        message: `OBX group "${group.subId}" references unallowlisted gene "${group.geneToken}".`,
        path: `OBX[subId=${group.subId}]`,
      });
      continue;
    }
    if ([...group.geneNames, group.diplotypeText, group.phenotypeText].some((text) => text && namesOtherGene(text, resolvedGene.symbol))) {
      holdReasons.push({
        code: 'conflicting-target-calls',
        message: `OBX group "${group.subId}" names another gene than ${resolvedGene.symbol}.`,
        path: `OBX[subId=${group.subId}]`,
      });
      continue;
    }

    let analyticalState: PgxCanonicalFinding['analyticalState'] = 'no-call';
    let reportedCall: PgxCanonicalFinding['reportedCall'] = null;
    let copyNumber = group.copyNumber;

    if (group.diplotypeText) {
      const parsed = parseDiscreteGenotypeCall(group.diplotypeText, group.copyNumber);
      analyticalState = parsed.analyticalState;
      reportedCall = parsed.call;
      copyNumber = parsed.inferredCopyNumber;
      if (parsed.invalidFormat) {
        holdReasons.push({
          code: 'invalid-diplotype-format',
          message: `Gene ${resolvedGene.symbol} has unrecognized genotype format "${group.diplotypeText}".`,
          path: `OBX[subId=${group.subId}]`,
        });
      } else if (parsed.analyticalState === 'ambiguous' || parsed.analyticalState === 'no-call') {
        holdReasons.push({
          code: 'ambiguous-or-unresolved-call',
          message: `Gene ${resolvedGene.symbol} has ${parsed.analyticalState} call "${group.diplotypeText}".`,
          path: `OBX[subId=${group.subId}]`,
        });
      } else if (parsed.contradictsCopyNumber) {
        holdReasons.push({
          code: 'conflicting-target-calls',
          message: `Gene ${resolvedGene.symbol} has a copy number that differs from the copies in its genotype.`,
          path: `OBX[subId=${group.subId}]`,
        });
      }
    } else if (group.variantHgvs) {
      if (group.variantsDisagree) {
        holdReasons.push({
          code: 'conflicting-target-calls',
          message: `OBX group "${group.subId}" states two different variants.`,
          path: `OBX[subId=${group.subId}]`,
        });
      }
      analyticalState = 'resolved';
      reportedCall = { kind: 'variant', originalText: group.variantHgvs, hgvs: group.variantHgvs };
    } else if (group.copyNumber !== null) {
      analyticalState = 'resolved';
      reportedCall = { kind: 'copy-number', originalText: `CN=${group.copyNumber}`, copyNumber: group.copyNumber };
    } else {
      holdReasons.push({
        code: 'ambiguous-or-unresolved-call',
        message: `OBX group "${group.subId}" for ${resolvedGene.symbol} has no discrete genotype/variant/copy-number value.`,
        path: `OBX[subId=${group.subId}]`,
      });
    }

    const finding: PgxCanonicalFinding = {
      findingId: `hl7-obx-${group.subId}`,
      gene: resolvedGene.symbol,
      hgncId: resolvedGene.hgncId,
      loincCode: valueCodeOf(group),
      status: group.status,
      analyticalState,
      reportedCall,
      labPhenotype: group.phenotypeText,
      labActivityScore: null,
      copyNumber,
      limitations: group.notes,
      sourceObservationRef: `OBX[setId=${group.firstSetId},subId=${group.subId}]`,
    };

    const existing = findingsByGene.get(resolvedGene.symbol);
    if (existing) {
      const existingText = existing.reportedCall?.originalText ?? null;
      const newText = finding.reportedCall?.originalText ?? null;
      if (existingText !== newText || existing.copyNumber !== finding.copyNumber) {
        holdReasons.push({
          code: 'conflicting-target-calls',
          message: `Conflicting calls for ${resolvedGene.symbol}: "${existingText ?? 'none'}" vs "${newText ?? 'none'}".`,
          path: `OBX[subId=${group.subId}]`,
        });
      } else if (existing.labPhenotype && group.phenotypeText && !isSameText(existing.labPhenotype, group.phenotypeText)) {
        holdReasons.push({
          code: 'conflicting-target-calls',
          message: `Conflicting phenotypes for ${resolvedGene.symbol}.`,
          path: `OBX[subId=${group.subId}]`,
        });
      }
    } else {
      findingsByGene.set(resolvedGene.symbol, finding);
    }
    findings.push(finding);
  }

  if (findings.length === 0) {
    holdReasons.push({
      code: 'no-pgx-findings',
      message: 'HL7 v2 ORU^R01 contained no valid PGx findings.',
      path: 'OBX',
    });
  }

  const dedupLimitations = Array.from(new Set([...reportLimitations, ...findings.flatMap((f) => f.limitations)]));
  const genomeVersions = genomeVersionsIn(dedupLimitations);
  const referenceAssembly = genomeVersions[0] ?? null;
  if (genomeVersions.length > 1) {
    holdReasons.push({
      code: 'conflicting-target-calls',
      message: `NTE notes name two genome versions: ${genomeVersions.join(' and ')}.`,
      path: 'NTE',
    });
  }
  const pharmVarVersions = pharmVarVersionsIn(dedupLimitations);
  const nomenclatureVersion = pharmVarVersions[0] ?? null;
  if (pharmVarVersions.length > 1) {
    holdReasons.push({
      code: 'conflicting-target-calls',
      message: `NTE notes name different PharmVar versions: ${pharmVarVersions.join(' and ')}.`,
      path: 'NTE',
    });
  }
  if (dedupLimitations.length === 0) {
    holdReasons.push({
      code: 'missing-assay-limitations',
      message: 'HL7 v2 ORU^R01 is missing NTE assay limitation notes required for deterministic clinical review.',
      path: 'NTE',
    });
  }

  return finishIngestion({
    schemaVersion: PGX_INGESTION_SCHEMA_VERSION,
    channel: 'hl7-v2-oru-r01',
    status: holdReasons.length === 0 ? 'ready' : 'held',
    holdReasons,
    synthetic,
    clinicalUse: 'not-approved',
    actionable: false,
    provenance: {
      rawPayloadSha256: rawSha,
      rawPayloadBytes: rawBytes,
      sourceReportId: fillerOrderNumber ?? hl7MessageControlId,
      placerOrderNumber,
      fillerOrderNumber,
      laboratoryId,
      issuedAt,
      receivedAt,
      reportStatus: obrStatusRaw ? (OBR_STATUS_MAP[obrStatusRaw] ?? obrStatusRaw) : null,
      ...(hl7MessageControlId ? { hl7MessageControlId } : {}),
      ...(hl7Version ? { hl7Version } : {}),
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
