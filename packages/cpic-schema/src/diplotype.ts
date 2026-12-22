/**
 * Diplotype helpers shared by the knowledge-file validation and the engine, so the two can never
 * disagree on what "*1/*2" means. Version 1 handles diploid genes written "allele/allele", and
 * schema 1.4 extends activity-score maps with explicit copy-number notation such as "*1x2/*4".
 */

export interface CopyNumberSupport {
  readonly maxCopies: number;
  readonly copyableAlleles?: readonly string[];
}

export interface ResolvedAlleleCall {
  readonly name: string;
  readonly base: string;
  readonly copies: number;
}

export interface ResolvedDiplotype {
  readonly canonical: string;
  readonly left: ResolvedAlleleCall;
  readonly right: ResolvedAlleleCall;
}

const COPY_NUMBER_ALLELE = /^([A-Za-z0-9*._>:+-]+?)x([1-9][0-9]*)$/;

/** Splits "a/b" into its two alleles, or returns undefined if the text is not exactly that form. */
export function splitDiplotype(text: string): [string, string] | undefined {
  const parts = text.split('/');
  if (parts.length !== 2) return undefined;
  const [first, second] = parts as [string, string];
  if (first === '' || second === '') return undefined;
  if (first !== first.trim() || second !== second.trim()) return undefined;
  return [first, second];
}

/** Parses an allele with an explicit integer copy count (e.g., "*1x2" -> { base: "*1", copies: 2 }). */
export function parseCopyNumberAllele(text: string): { base: string; copies: number } | undefined {
  const match = COPY_NUMBER_ALLELE.exec(text);
  if (!match) return undefined;
  const copies = Number(match[2]);
  if (!Number.isSafeInteger(copies) || copies < 1) return undefined;
  return { base: match[1]!, copies };
}

function resolveSide(alleleNames: readonly string[], side: string, copyNumberSupport?: CopyNumberSupport): (ResolvedAlleleCall & { order: number }) | undefined {
  const exactIndex = alleleNames.indexOf(side);
  if (exactIndex !== -1) return { name: side, base: side, copies: 1, order: exactIndex };
  if (!copyNumberSupport) return undefined;
  const parsed = parseCopyNumberAllele(side);
  if (!parsed || parsed.copies > copyNumberSupport.maxCopies) return undefined;
  const baseIndex = alleleNames.indexOf(parsed.base);
  if (baseIndex === -1) return undefined;
  if (copyNumberSupport.copyableAlleles && !copyNumberSupport.copyableAlleles.includes(parsed.base)) return undefined;
  return { name: `${parsed.base}x${parsed.copies}`, base: parsed.base, copies: parsed.copies, order: baseIndex };
}

/**
 * Resolves a diplotype string into canonical order, supporting explicit copy-number notation on schema 1.4 maps
 * that opt in via `copyNumberSupport`. Exact allele definitions take precedence over `xN` parsing.
 */
export function resolveDiplotypeAlleles(alleleNames: readonly string[], text: string, copyNumberSupport?: CopyNumberSupport): ResolvedDiplotype | undefined {
  const parts = splitDiplotype(text);
  if (!parts) return undefined;
  const first = resolveSide(alleleNames, parts[0], copyNumberSupport);
  const second = resolveSide(alleleNames, parts[1], copyNumberSupport);
  if (!first || !second) return undefined;
  const firstLeads = first.order < second.order || (first.order === second.order && first.copies <= second.copies);
  const [left, right] = firstLeads ? [first, second] : [second, first];
  return {
    canonical: `${left.name}/${right.name}`,
    left: { name: left.name, base: left.base, copies: left.copies },
    right: { name: right.name, base: right.base, copies: right.copies },
  };
}

/**
 * The one spelling of a diplotype: its two alleles ordered by their position in the gene's allele
 * list. "*2/*1" and "*1/*2" are the same diplotype. Returns undefined if an allele is unknown.
 */
export function canonicalDiplotype(alleleNames: readonly string[], text: string): string | undefined {
  return resolveDiplotypeAlleles(alleleNames, text)?.canonical;
}

/** Activity scores are compared as whole hundredths so 0.1 + 0.2 is exactly 0.3. */
export function toHundredths(value: number): number {
  return Math.round(value * 100);
}

/** True if the number has at most two decimal places. */
export function hasAtMostTwoDecimals(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value * 100 - Math.round(value * 100)) < 1e-9;
}

/** Schema 1.5 numeric predicates compare as exact integer thousandths to avoid floating-point drift. */
export function toThousandths(value: number): number {
  return Math.round(value * 1000);
}

/** True if the number has at most three decimal places. */
export function hasAtMostThreeDecimals(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6;
}
