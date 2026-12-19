import crypto from 'node:crypto';
import type { PgxCanonicalCall } from './contracts';

export function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Deterministic UUID-formatted URN derived from a stable seed, ensuring identical
 * order requests produce byte-identical FHIR Bundles.
 */
export function deterministicUrnUuid(seed: string): string {
  const hex = sha256Hex(seed).slice(0, 32);
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const UNRESOLVED_MARKERS = /^(no call|nocall|indeterminate|not tested|nottested|unable to determine|unresolved|ambiguous|pending|n\/a|\?)$/i;
const STAR_DIPLOTYPE_RE = /^\*[A-Za-z0-9.+_-]+\/\*[A-Za-z0-9.+_-]+$/;
const HLA_DIPLOTYPE_RE = /^(?:Positive|Negative|Carrier|Non-carrier|HLA-[AB]\*\d{2}:\d{2}(?:\/HLA-[AB]\*\d{2}:\d{2})?)$/i;
const VKORC1_RS_RE = /^(?:[ACGT]\/[ACGT]|-1639 [ACGT]\/[ACGT])$/i;
const SINGLE_STAR_ALLELE_RE = /^\*[A-Za-z0-9.+_-]+$/;
const ALLELE_COPY_SUFFIX_RE = /x(\d+)$/;

export interface ParsedCallOutcome {
  analyticalState: 'resolved' | 'no-call' | 'ambiguous' | 'not-tested';
  call: PgxCanonicalCall | null;
  inferredCopyNumber: number | null;
  invalidFormat: boolean;
  /** The laboratory's copy number differs from the copies its genotype text states. */
  contradictsCopyNumber?: boolean;
}

/** The total copies a diplotype states through an xN suffix (e.g., *1/*2x2 => 1 + 2 = 3), or null when it has none. */
function copiesStatedInDiplotype(diplotype: string): number | null {
  const suffixes = diplotype.split('/').map((allele) => allele.match(ALLELE_COPY_SUFFIX_RE));
  if (suffixes.every((suffix) => suffix === null)) return null;
  const total = suffixes.reduce((sum, suffix) => sum + (suffix ? Number.parseInt(suffix[1], 10) : 1), 0);
  return total <= 20 ? total : null;
}

/** *5 is a deleted gene and "+" joins alleles on one chromosome: for these the xN suffixes do not give the total. */
const COPIES_NOT_SUMMABLE_RE = /\*5(?!\d)|\+/;

/**
 * Parses a discrete laboratory genotype/diplotype string deterministically without
 * guessing or mutating `originalText`.
 */
export function parseDiscreteGenotypeCall(rawText: string, explicitCopyNumber: number | null = null): ParsedCallOutcome {
  const originalText = rawText.trim();
  if (!originalText || originalText.length > 200) {
    return { analyticalState: 'no-call', call: null, inferredCopyNumber: null, invalidFormat: true };
  }

  const collapsed = originalText.replace(/\s+/g, ' ');

  if (/^not ?tested$/i.test(collapsed)) {
    return { analyticalState: 'not-tested', call: null, inferredCopyNumber: null, invalidFormat: false };
  }

  if (UNRESOLVED_MARKERS.test(collapsed)) {
    return {
      analyticalState: 'no-call',
      call: { kind: 'unresolved', originalText, candidates: [] },
      inferredCopyNumber: null,
      invalidFormat: false,
    };
  }

  // Explicit ambiguity such as "*1/*4 or *2/*4" or "*1/*10 | *1/*36"
  if (/\bor\b|[|;?]/i.test(collapsed)) {
    const candidates = collapsed
      .split(/\bor\b|[|;]/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== '?');
    return {
      analyticalState: 'ambiguous',
      call: { kind: 'unresolved', originalText, candidates: Array.from(new Set(candidates)) },
      inferredCopyNumber: null,
      invalidFormat: false,
    };
  }

  // Strip leading gene prefix if a lab included it (e.g., "CYP2C19 *1/*2"), while keeping originalText untouched.
  const normalizedToken = collapsed.replace(/^[A-Z0-9-]{2,12} (?=\*|-1639|[ACGT]\/[ACGT]|HLA-)/i, '').trim();

  if (STAR_DIPLOTYPE_RE.test(normalizedToken)) {
    const statedCopies = copiesStatedInDiplotype(normalizedToken);
    const copyNumber = explicitCopyNumber ?? statedCopies;
    return {
      analyticalState: 'resolved',
      call: {
        kind: 'diplotype',
        originalText,
        value: normalizedToken,
        copyNumber,
      },
      inferredCopyNumber: copyNumber,
      invalidFormat: false,
      contradictsCopyNumber: statedCopies !== null && statedCopies !== copyNumber && !COPIES_NOT_SUMMABLE_RE.test(normalizedToken),
    };
  }

  if (VKORC1_RS_RE.test(normalizedToken) || HLA_DIPLOTYPE_RE.test(normalizedToken)) {
    return {
      analyticalState: 'resolved',
      call: {
        kind: 'diplotype',
        originalText,
        value: normalizedToken,
        copyNumber: explicitCopyNumber,
      },
      inferredCopyNumber: explicitCopyNumber,
      invalidFormat: false,
    };
  }

  if (SINGLE_STAR_ALLELE_RE.test(normalizedToken)) {
    return {
      analyticalState: 'resolved',
      call: {
        kind: 'allele',
        originalText,
        value: normalizedToken,
      },
      inferredCopyNumber: explicitCopyNumber,
      invalidFormat: false,
    };
  }

  return {
    analyticalState: 'ambiguous',
    call: { kind: 'unresolved', originalText, candidates: [] },
    inferredCopyNumber: null,
    invalidFormat: true,
  };
}
