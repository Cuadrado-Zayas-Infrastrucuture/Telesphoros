import { createHash } from 'node:crypto';
import { AI_PGX_CONTEXT_VERSION, AI_PGX_JSONLD_CONTEXT, aiPgxContextInputSchema, aiPgxContextSchema, type AiPgxContext, type AiPgxContextInput } from './schema';

const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/;
const MRN_LABEL_RE = /\bMRN\s{0,2}[:#]\s{0,2}[A-Za-z0-9-]{1,32}/i;
const PHONE_RE = /\b\d{3}[-.]\d{3}[-.]\d{4}\b/;

function looksLikeEmail(value: string): boolean {
  for (const rawToken of value.split(/\s+/)) {
    const token = rawToken.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    const at = token.indexOf('@');
    if (at <= 0 || at !== token.lastIndexOf('@')) continue;
    const domain = token.slice(at + 1);
    const dot = domain.lastIndexOf('.');
    if (dot > 0 && domain.length - dot - 1 >= 2) return true;
  }
  return false;
}

function containsDirectIdentifier(value: unknown): boolean {
  if (typeof value === 'string') {
    return looksLikeEmail(value) || SSN_RE.test(value) || MRN_LABEL_RE.test(value) || PHONE_RE.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(containsDirectIdentifier);
  }
  if (value !== null && typeof value === 'object') {
    return Object.values(value).some(containsDirectIdentifier);
  }
  return false;
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(',')}}`;
}

/**
 * Projects deterministic PGx evaluation facts, active medications, phenoconversion
 * notices, and assay limitations into a token-efficient, JSON-LD-annotated
 * `AiPgxContext` envelope with a deterministic SHA-256 digest.
 *
 * Refuses direct patient identifiers (email, SSN, MRN, phone) and duplicate genes.
 */
export function projectAiPgxContext(rawInput: AiPgxContextInput): AiPgxContext {
  const input = aiPgxContextInputSchema.parse(rawInput);

  if (containsDirectIdentifier(input)) {
    throw new Error('AiPgxContext input contains a direct patient identifier (email, SSN, MRN, or phone).');
  }

  const seenGenes = new Set<string>();
  for (const finding of input.geneFindings) {
    if (seenGenes.has(finding.gene)) {
      throw new Error(`Duplicate gene finding in AiPgxContext: ${finding.gene}`);
    }
    seenGenes.add(finding.gene);
  }

  const sortedMeds = [...input.activeMedications].sort((a, b) => a.rxcui.localeCompare(b.rxcui));
  const sortedGenes = [...input.geneFindings].sort((a, b) => a.gene.localeCompare(b.gene));
  const sortedAssessments = [...input.deterministicDrugAssessments].sort((a, b) => a.rxcui.localeCompare(b.rxcui));

  const body = {
    '@context': { ...AI_PGX_JSONLD_CONTEXT },
    schemaVersion: AI_PGX_CONTEXT_VERSION,
    dataClass: 'phi' as const,
    synthetic: input.synthetic,
    clinicalUse: 'not-approved' as const,
    actionable: false as const,
    knowledgeSetId: input.knowledgeSetId,
    generatedAt: input.generatedAt,
    patientContext: {
      ageBand: input.ageBand,
      activeMedications: sortedMeds,
    },
    geneFindings: sortedGenes,
    deterministicDrugAssessments: sortedAssessments,
  };

  const contextDigest = createHash('sha256').update(canonicalStringify(body)).digest('hex');

  return aiPgxContextSchema.parse({
    ...body,
    contextDigest,
  });
}
