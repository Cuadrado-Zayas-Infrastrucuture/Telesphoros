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
