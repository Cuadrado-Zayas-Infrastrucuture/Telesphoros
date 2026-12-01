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

const UNRESOLVED_MARKERS = /^(no\s*call|indeterminate|not\s*tested|unable\s*to\s*determine|unresolved|ambiguous|pending|n\/a|\?)$/i;
const STAR_DIPLOTYPE_RE = /^\*[A-Za-z0-9.+_-]+(?:x[0-9]+)?\/\*[A-Za-z0-9.+_-]+(?:x[0-9]+)?$/;
const HLA_DIPLOTYPE_RE = /^(?:Positive|Negative|Carrier|Non-carrier|HLA-[AB]\*\d{2}:\d{2}(?:\/HLA-[AB]\*\d{2}:\d{2})?)$/i;
const VKORC1_RS_RE = /^(?:[ACGT]\/[ACGT]|-1639\s*[ACGT]\/[ACGT])$/i;
const SINGLE_STAR_ALLELE_RE = /^\*[A-Za-z0-9.+_-]+$/;
const COPY_MULTIPLIER_RE = /x(\d+)/g;

export interface ParsedCallOutcome {
  analyticalState: 'resolved' | 'no-call' | 'ambiguous' | 'not-tested';
  call: PgxCanonicalCall | null;
  inferredCopyNumber: number | null;
  invalidFormat: boolean;
}

/**
 * Parses a discrete laboratory genotype/diplotype string deterministically without
 * guessing or mutating `originalText`.
 */
export function parseDiscreteGenotypeCall(rawText: string, explicitCopyNumber: number | null = null): ParsedCallOutcome {
  const originalText = rawText.trim();
  if (!originalText) {
    return { analyticalState: 'no-call', call: null, inferredCopyNumber: null, invalidFormat: true };
  }

  if (/^not\s*tested$/i.test(originalText)) {
    return { analyticalState: 'not-tested', call: null, inferredCopyNumber: null, invalidFormat: false };
  }

  if (UNRESOLVED_MARKERS.test(originalText)) {
    return {
      analyticalState: 'no-call',
      call: { kind: 'unresolved', originalText, candidates: [] },
      inferredCopyNumber: null,
      invalidFormat: false,
    };
  }

  // Explicit ambiguity such as "*1/*4 or *2/*4" or "*1/*10 | *1/*36"
  if (/\bor\b|\||;|\?/i.test(originalText)) {
    const candidates = originalText
      .split(/\s+or\s+|\s*\|\s*|\s*;\s*/i)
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
  const normalizedToken = originalText.replace(/^[A-Z0-9-]{2,12}\s+(?=\*|-1639|[ACGT]\/[ACGT]|HLA-)/i, '').trim();

  if (STAR_DIPLOTYPE_RE.test(normalizedToken)) {
    let copyNumber = explicitCopyNumber;
    if (copyNumber === null) {
      const multipliers = [...normalizedToken.matchAll(COPY_MULTIPLIER_RE)].map((m) => Number.parseInt(m[1], 10));
      if (multipliers.length > 0) {
        // Two-allele diplotype where one or both alleles carry an explicit xN copy multiplier (e.g., *1/*2x2 => 1 + 2 = 3).
        const [a, b] = normalizedToken.split('/');
        const countCopies = (allele: string) => {
          const match = allele.match(/x(\d+)$/);
          return match ? Number.parseInt(match[1], 10) : 1;
        };
        const total = countCopies(a) + countCopies(b);
        if (Number.isInteger(total) && total >= 0 && total <= 20) {
          copyNumber = total;
        }
      }
    }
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
