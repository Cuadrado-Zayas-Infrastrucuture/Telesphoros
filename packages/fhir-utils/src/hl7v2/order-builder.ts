import { pgxLabOrderRequestSchema, type PgxLabOrderRequest } from '../contracts';
import { PGX_LOINC_CODES, resolveAllowlistedGene, SPECIMEN_SNOMED_CODES } from '../terminology';

/**
 * Escapes HL7 v2.5.1 special delimiter characters (`|`, `^`, `~`, `\`, `&`).
 */
export function escapeHl7Value(value: string): string {
  return value.replace(/\\/g, '\\E\\').replace(/\|/g, '\\F\\').replace(/\^/g, '\\S\\').replace(/&/g, '\\T\\').replace(/~/g, '\\R\\');
}

/**
 * Unescapes standard HL7 v2.5.1 escape sequences back to literal text.
 */
export function unescapeHl7Value(value: string): string {
  return value.replace(/\\(E|F|S|T|R)\\/g, (_match, code: string) => {
    switch (code) {
      case 'E':
        return '\\';
      case 'F':
        return '|';
      case 'S':
        return '^';
      case 'T':
        return '&';
      case 'R':
        return '~';
      default:
        return code;
    }
  });
}

function formatHl7Timestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid ISO timestamp: ${iso}`);
  }
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

const HL7_PRIORITY_MAP: Record<PgxLabOrderRequest['priority'], string> = {
  routine: 'R',
  urgent: 'A',
  stat: 'S',
};

/**
 * Builds a deterministic HL7 v2.5.1 `OML^O21^OML_O21` laboratory order message
 * (segments terminated by `\r`) for a Telesphoros PGx panel order.
 */
export function buildHl7OmlO21(input: PgxLabOrderRequest): string {
  const req = pgxLabOrderRequestSchema.parse(input);
  const ts = formatHl7Timestamp(req.authoredOn);
  const specimenCoding = SPECIMEN_SNOMED_CODES[req.specimenType];
  const resolvedGenes = req.targetGenes.map((symbol) => {
    const resolved = resolveAllowlistedGene(symbol);
    if (!resolved) {
      throw new Error(`Unallowlisted gene in HL7 PGx order: ${symbol}`);
    }
    return resolved;
  });

  const processingId = req.synthetic ? 'T' : 'P';
  const dob = req.patientDob ? req.patientDob.replace(/-/g, '') : '';
  const npiField = req.practitionerNpi ? `${escapeHl7Value(req.practitionerNpi)}^^^NPI` : escapeHl7Value(req.practitionerRef);
  const geneList = resolvedGenes.map((g) => `${g.symbol}[${g.hgncId}]`).join(', ');

  const segments = [
    `MSH|^~\\&|TELESPHOROS|${escapeHl7Value(req.tenantId)}|PGX_LAB|${escapeHl7Value(req.orderingOrganization)}|${ts}||OML^O21^OML_O21|${escapeHl7Value(req.orderId)}|${processingId}|2.5.1`,
    `PID|1||${escapeHl7Value(req.patientRef)}^^^TELESPHOROS||SYNTHETIC^PATIENT||${dob}`,
    `ORC|NW|${escapeHl7Value(req.orderId)}|||||^^^${ts}^^${HL7_PRIORITY_MAP[req.priority]}||${ts}|||${npiField}`,
    `OBR|1|${escapeHl7Value(req.orderId)}||${PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT.code}^${escapeHl7Value(req.panelDisplay)}^LN^${escapeHl7Value(req.panelCode)}^${escapeHl7Value(req.panelDisplay)}^L|||${ts}|||||||||${npiField}`,
    `NTE|1|L|${escapeHl7Value(`TARGETS:${geneList};TAT:${req.tatTier};CONSENT:${req.consentRecordId}`)}`,
    `SPM|1|${escapeHl7Value(req.orderId)}-SPM-1||${specimenCoding.code}^${escapeHl7Value(specimenCoding.display)}^SCT`,
  ];

  return `${segments.join('\r')}\r`;
}
