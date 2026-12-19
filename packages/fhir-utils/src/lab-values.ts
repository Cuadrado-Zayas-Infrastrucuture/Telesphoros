import { resolveAllowlistedGene } from './terminology';

/** A copy number stated as one exact count from 0 to 20. ">=3", "3+", "2.6" or a word is not one, and is never rounded or cut to fit. */
export function readExactCopyNumber(text: string): number | null {
  if (!/^\d{1,2}(?:\.0+)?$/.test(text)) return null;
  const count = Number(text);
  return count <= 20 ? count : null;
}

/** The same words, whatever the letter case and spacing. */
export function isSameText(a: string, b: string): boolean {
  const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
  return plain(a) === plain(b);
}

/** The same gene, whether named by symbol or by HGNC id. */
export function isSameGene(a: string, b: string): boolean {
  const gene = resolveAllowlistedGene(a);
  return gene ? gene === resolveAllowlistedGene(b) : isSameText(a, b);
}

/** True when the text names a gene other than the one its result is filed under, such as "CYP2C19 *1/*2" sent for CYP2D6. */
export function namesOtherGene(text: string, symbol: string): boolean {
  const words = text
    .trim()
    .toUpperCase()
    .split(/[\s*/:,;()[\]]+/)
    .filter((word) => word.length > 0);
  if (words.some((word) => (resolveAllowlistedGene(word)?.symbol ?? symbol) !== symbol)) return true;
  // A leading symbol outside the allowlist, such as CYP1A2. An rs number names a variant, not a gene.
  const first = words[0] ?? '';
  return /^(?!RS\d)(?=.*\d)[A-Z][A-Z0-9-]{3,11}$/.test(first) && !resolveAllowlistedGene(first);
}

/** The PharmVar versions that the notes mention, each once, in the order found. "v6.1", "6.1" and "6.1.0" are one version. */
export function pharmVarVersionsIn(notes: readonly string[]): string[] {
  const found = notes.flatMap((note) => note.match(/PharmVar\s+v?\d+(?:\.\d+)*/gi) ?? []);
  const number = (version: string) => version.replace(/^\D+/, '').replace(/(?:\.0+)+$/, '');
  return found.filter((version, i) => found.findIndex((other) => number(other) === number(version)) === i);
}

/** The genome versions (GRCh37, GRCh38) that the notes mention, each once, in the order found. */
export function genomeVersionsIn(notes: readonly string[]): string[] {
  const found = notes.flatMap((note) => note.match(/GRCh\d{2}/gi) ?? []);
  return found.filter((version, i) => found.findIndex((other) => isSameText(other, version)) === i);
}
