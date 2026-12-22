import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { GENE_MODIFIER_LIST_KIND, type GeneMapFile, guidelineContextsOverlap, type GuidelineFile, knowledgeFileSchema, type KnowledgeFile } from '@telesphoros/cpic-schema';
import { canonicalJson, contentSha256, fullSha256, knowledgeSetId } from './content-hash';
import { genesKey, type KnowledgeFileInfo, KnowledgeSet } from './knowledge-set';
import { checkSignatures, type SignerKeys } from './signatures';

export type KnowledgeMode = 'production' | 'non-production';

/**
 * The origins whose content production may load. An allowlist, so an origin added to the schema stays out of production until it is approved
 * here, in a reviewed change: there is no setting for it. `dpwg` and `fda` are not approved.
 */
const PRODUCTION_ORIGINS: ReadonlySet<string> = new Set(['cpic', 'pharmgkb', 'pharmvar']);

/** Every distinct origin a file states, sorted: the gene map's, or those of a guideline's cells. Empty for schema 1.2, which states none. */
function statedOrigins(file: KnowledgeFile): string[] {
  const origins = file.kind === 'guideline' ? file.recommendations.map((row) => row.origin) : [file.origin];
  return [...new Set(origins.filter((origin) => origin !== undefined))].sort();
}

export interface LoadKnowledgeOptions {
  /** The knowledge directory, e.g. <repo>/knowledge/cpic. */
  directory: string;
  /**
   * Required, with no default, so nobody gets the relaxed rules by forgetting to say.
   * "production" refuses unreviewed and synthetic content; the caller derives it from NODE_ENV.
   */
  mode: KnowledgeMode;
  /** The public keys of the signers whose signatures count (KNOWLEDGE_SIGNER_KEYS). Checked under the production rules only; none by default. */
  signerKeys?: SignerKeys;
}

/** Thrown when the knowledge directory is not safe to use. `problems` lists EVERY problem found, not only the first. */
export class KnowledgeLoadError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Knowledge could not be loaded (${problems.length} problem${problems.length === 1 ? '' : 's'}):\n- ${problems.join('\n- ')}`);
    this.name = 'KnowledgeLoadError';
  }
}

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 500;
/** Subdirectory → the one kind of file allowed in it. `gene-drug-pairs` is reserved and must stay empty. */
const SUBDIRECTORIES: Readonly<Record<string, KnowledgeFile['kind'] | null>> = {
  phenotypes: 'gene-phenotype-map',
  guidelines: 'guideline',
  'gene-drug-pairs': null,
};
const IGNORED_FILES = new Set(['.gitkeep', 'README.md']);

interface Candidate {
  path: string;
  file: KnowledgeFile;
}

/**
 * Reads, validates and cross-checks the knowledge directory.
 *
 * It fails CLOSED. Anything it does not recognise (a stray file, a typo'd folder, a symlink, a
 * file for the wrong folder) is an error, never silently skipped, because skipped knowledge looks
 * exactly like "no guideline for this drug". All problems are collected and reported together.
 */
export async function loadKnowledge(options: LoadKnowledgeOptions): Promise<KnowledgeSet> {
  // Fail closed: anything other than an explicit "non-production" gets the production rules, even if a
  // caller outside TypeScript passes nothing or a misspelling.
  const strict = options.mode !== 'non-production';
  const problems: string[] = [];
  const candidates = await readCandidates(options.directory, problems);

  const geneMaps = new Map<string, GeneMapFile>();
  const guidelines: GuidelineFile[] = [];
  const guidelineKeys = new Set<string>();
  const ids = new Set<string>();
  const infos: KnowledgeFileInfo[] = [];

  for (const { path, file } of candidates) {
    if (ids.has(file.id)) problems.push(`${path}: id "${file.id}" is used by another file.`);
    ids.add(file.id);

    // A signature binds a reviewer to specific content. Edited since? Then it is not reviewed.
    const hash = contentSha256(file);
    if (file.review.status === 'reviewed' && file.review.contentSha256 !== hash) {
      problems.push(`${path}: the content changed after it was reviewed (hash mismatch). It must be reviewed again.`);
    }

    if (strict) {
      if (file.synthetic) problems.push(`${path}: synthetic test content is not allowed in production.`);
      if (file.review.status !== 'reviewed') problems.push(`${path}: unreviewed content is not allowed in production.`);
      // Spec 033 K2-4: a 1.2 file has no origin, which counts as "unknown". Synthetic and unreviewed files are refused above anyway.
      if (file.schemaVersion === '1.2') problems.push(`${path}: schema 1.2 states no origin; production needs schema 1.3 with a stated origin.`);
      for (const origin of statedOrigins(file)) {
        if (!PRODUCTION_ORIGINS.has(origin)) problems.push(`${path}: content of origin "${origin}" is not approved for production.`);
      }
    }
    // Two signers, with keys configured outside the repository, stand behind every real reviewed file (audit CLIN-01). A synthetic, unreviewed or
    // schema 1.2 file is refused above, so its signatures are not checked as well.
    let signedBy: string[] | undefined;
    if (strict && !file.synthetic && file.review.status === 'reviewed' && file.schemaVersion !== '1.2') {
      const checked = checkSignatures(path, file, hash, options.signerKeys ?? new Map());
      problems.push(...checked.problems);
      signedBy = checked.signedBy;
    }

    if (file.kind === 'gene-phenotype-map') {
      if (geneMaps.has(file.gene)) problems.push(`${path}: gene ${file.gene} already has a phenotype map.`);
      geneMaps.set(file.gene, file);
    } else {
      const groupKey = `${file.drug}\0${genesKey(file)}`;
      const ctxKey = file.context ? canonicalJson(file.context) : '';
      const key = `${groupKey}\0${ctxKey}`;
      if (guidelineKeys.has(key)) {
        problems.push(`${path}: there is already a guideline for ${file.drug} and ${file.genes.join(' + ')} with this context.`);
      }
      guidelineKeys.add(key);
      guidelines.push(file);
    }

    infos.push({
      path,
      kind: file.kind,
      id: file.id,
      synthetic: file.synthetic,
      reviewStatus: file.review.status,
      contentSha256: hash,
      ...(signedBy ? { signedBy } : {}),
    });
  }

  const guidelineById = new Map(guidelines.map((guideline) => [guideline.id, guideline]));
  const supersededBy = new Map<string, string>();
  for (const { path, file } of candidates) {
    if (file.kind !== 'guideline') continue;
    for (const gene of file.genes) {
      const map = geneMaps.get(gene);
      if (!map) {
        problems.push(`${path}: no phenotype map exists for gene ${gene}.`);
        continue;
      }
      for (const entry of [...file.recommendations, ...(file.notCovered ?? [])]) {
        const phenotype = entry.when[gene];
        if (phenotype !== undefined && !map.phenotypes.includes(phenotype)) {
          problems.push(`${path}: phenotype "${phenotype}" is not one of the phenotypes defined for ${gene}.`);
        }
        if (entry.whenPredicates?.activityScores?.[gene] !== undefined) {
          const mapsActivity = map.method?.type === 'activity-score' || map.method?.type === 'quantitative-activity';
          if (!mapsActivity) {
            problems.push(`${path}: gene ${gene} does not map activity scores, so whenPredicates.activityScores.${gene} cannot be evaluated.`);
          }
        }
      }
    }
    if (strict) checkCoverage(path, file, geneMaps, problems);
    checkSupersession(path, file, guidelineById, supersededBy, problems);
  }
  checkContextGroups(candidates, problems);
  checkIdentifierKeys(candidates, problems);

  if (problems.length > 0) throw new KnowledgeLoadError(problems);

  const id = knowledgeSetId(candidates.map(({ path, file }) => ({ path, fullSha256: fullSha256(file) })));
  return new KnowledgeSet(id, strict ? 'production' : 'non-production', [...geneMaps.values()], guidelines, infos);
}

const MAX_LISTED_GAPS = 3;

/**
 * Production only: every combination of the phenotypes of the guideline's genes must be a cell or signed as not covered. A gap would otherwise
 * be signed and shown without anyone deciding it (audit DATA-01), and in a combined table it would also hide the single-gene table it replaces.
 * Outside production the gaps load, and the engine holds them as `knowledge-gap`.
 */
function checkCoverage(path: string, file: GuidelineFile, maps: ReadonlyMap<string, GeneMapFile>, problems: string[]): void {
  const phenotypes = file.genes.map((gene) => maps.get(gene)?.phenotypes);
  if (phenotypes.some((list) => list === undefined)) return; // already reported: no phenotype map for a gene
  const keyOf = (when: Readonly<Record<string, string | undefined>>) => JSON.stringify(file.genes.map((gene) => when[gene]));
  // Schema 1.5 partial/no-result rows omit a gene from `when`; count only full-phenotype rows toward Cartesian phenotype coverage.
  const fullPhenotypeEntries = [...file.recommendations, ...(file.notCovered ?? [])].filter((entry) => file.genes.every((gene) => entry.when[gene] !== undefined));
  const covered = new Set(fullPhenotypeEntries.map((entry) => keyOf(entry.when)));
  // Cells and markers are unique (the schema) and use defined phenotypes (checked above), so the count alone says how many are missing, and the
  // walk below meets at most `covered.size` covered combinations before it has listed enough gaps.
  const missing = phenotypes.reduce((count, list) => count * list!.length, 1) - covered.size;
  if (missing <= 0) return;
  const index = file.genes.map(() => 0);
  let listed = 0;
  while (listed < MAX_LISTED_GAPS) {
    const when = Object.fromEntries(file.genes.map((gene, position) => [gene, phenotypes[position]![index[position]!]!]));
    if (!covered.has(keyOf(when))) {
      problems.push(`${path}: has no cell for ${file.genes.map((gene) => `${gene} "${when[gene]}"`).join(' + ')}. Add the cell, or sign the combination under notCovered.`);
      listed += 1;
    }
    let position = file.genes.length - 1;
    while (position >= 0 && ++index[position]! === phenotypes[position]!.length) index[position--] = 0;
    if (position < 0) break;
  }
  if (missing > listed) problems.push(`${path}: and ${missing - listed} more combinations with no cell.`);
}

/**
 * A combined table may replace narrower single-gene tables for the same drug. The replaced tables
 * are then never shown on their own, so a mistake here would hide a guideline or allow a fallback.
 */
function checkSupersession(path: string, file: GuidelineFile, byId: ReadonlyMap<string, GuidelineFile>, supersededBy: Map<string, string>, problems: string[]): void {
  for (const id of file.supersedes) {
    const target = byId.get(id);
    if (!target) {
      problems.push(`${path}: supersedes "${id}", which is not a loaded guideline.`);
      continue;
    }
    if (target.drug !== file.drug) problems.push(`${path}: supersedes "${id}", which is for a different drug.`);
    const covered = target.genes.every((gene) => file.genes.includes(gene)) && target.genes.length < file.genes.length;
    if (!covered) problems.push(`${path}: supersedes "${id}", whose genes are not a smaller subset of this guideline's genes.`);
    if (target.supersedes.length > 0) problems.push(`${path}: supersedes "${id}", which itself supersedes others (chains are not allowed).`);
    const targetCtx = target.context ? canonicalJson(target.context) : '';
    const fileCtx = file.context ? canonicalJson(file.context) : '';
    if (targetCtx !== fileCtx) problems.push(`${path}: supersedes "${id}", whose clinical context differs.`);
    const other = supersededBy.get(id);
    if (other !== undefined && other !== file.id) problems.push(`${path}: "${id}" is already superseded by "${other}".`);
    supersededBy.set(id, file.id);
  }
}

/**
 * Spec 054: multiple guidelines for one `(drug, genes)` are permitted only when every guideline in that group declares a distinct
 * clinical context; mixing a context-free fallback with context-scoped tables would create ambiguity.
 */
function checkContextGroups(candidates: readonly Candidate[], problems: string[]): void {
  const groups = new Map<string, { hasContextFree: boolean; contextual: { path: string; file: GuidelineFile }[] }>();
  for (const { path, file } of candidates) {
    if (file.kind !== 'guideline') continue;
    const key = `${file.drug}\0${genesKey(file)}`;
    const group = groups.get(key) ?? { hasContextFree: false, contextual: [] };
    if (file.context === undefined) group.hasContextFree = true;
    else group.contextual.push({ path, file });
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    if (group.hasContextFree && group.contextual.length > 0) {
      for (const { path } of group.contextual) {
        problems.push(`${path}: cannot mix context-free and context-scoped guidelines for the same drug and genes.`);
      }
    }
    for (let i = 0; i < group.contextual.length; i++) {
      for (let j = i + 1; j < group.contextual.length; j++) {
        const a = group.contextual[i]!;
        const b = group.contextual[j]!;
        if (canonicalJson(a.file.context) === canonicalJson(b.file.context)) continue; // already reported above as exact duplicate
        if (guidelineContextsOverlap(a.file.context, b.file.context)) {
          problems.push(`${b.path}: overlapping clinical contexts with ${a.path} for ${b.file.drug} and ${b.file.genes.join(' + ')}.`);
        }
      }
    }
  }
}

/**
 * Spec 039 IK-1 and IK-2, in every mode: an RxNorm id names one drug and an HGNC id one gene, a drug states one RxNorm id in all its files,
 * and a drug is identified in all its files or in none (all schema 1.3+, or all 1.2). Without these, a lookup by id would pick whichever file
 * came last. Each problem names the drug and both files, never an id: the drug name is already a closed lower-case form.
 */
function checkIdentifierKeys(candidates: readonly Candidate[], problems: string[]): void {
  const rxcuiOfDrug = new Map<string, { rxcui: string; path: string }>();
  const drugOfRxcui = new Map<string, { drug: string; path: string }>();
  const geneOfHgnc = new Map<string, { gene: string; path: string }>();
  const versionOfDrug = new Map<string, { identified: boolean; version: string; path: string }>();
  for (const { path, file } of candidates) {
    const identified = file.schemaVersion !== '1.2';
    if (file.kind === 'gene-phenotype-map') {
      if (!identified || file.hgncId === undefined) continue;
      const owner = geneOfHgnc.get(file.hgncId);
      if (owner === undefined) geneOfHgnc.set(file.hgncId, { gene: file.gene, path });
      else if (owner.gene !== file.gene) problems.push(`${owner.path} and ${path} state the same HGNC id for two genes.`);
      continue;
    }
    const first = versionOfDrug.get(file.drug);
    if (first === undefined) versionOfDrug.set(file.drug, { identified, version: file.schemaVersion, path });
    else if (first.identified !== identified) {
      const [older, newer] = !first.identified ? [first.path, path] : [path, first.path];
      problems.push(
        `drug "${file.drug}": ${older} is schema 1.2 and ${newer} is ${identified ? file.schemaVersion : first.version}; a drug is identified in all its files or in none.`,
      );
    }
    if (!identified || file.rxcui === undefined) continue;
    const stated = rxcuiOfDrug.get(file.drug);
    if (stated === undefined) rxcuiOfDrug.set(file.drug, { rxcui: file.rxcui, path });
    else if (stated.rxcui !== file.rxcui) problems.push(`drug "${file.drug}": ${stated.path} and ${path} state different RxNorm ids.`);
    const owner = drugOfRxcui.get(file.rxcui);
    if (owner === undefined) drugOfRxcui.set(file.rxcui, { drug: file.drug, path });
    else if (owner.drug !== file.drug) problems.push(`${owner.path} and ${path} state the same RxNorm id for two drugs.`);
  }
}

async function readCandidates(directory: string, problems: string[]): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  let top;
  try {
    top = await readdir(directory, { withFileTypes: true });
  } catch {
    // intentional: the message below is the report; the system error text adds nothing the operator can act on
    problems.push(`The knowledge directory cannot be read: ${directory}`);
    return candidates;
  }

  for (const entry of top.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.isFile() && IGNORED_FILES.has(entry.name)) continue;
    if (!entry.isDirectory() || !(entry.name in SUBDIRECTORIES)) {
      problems.push(`${entry.name}: unexpected entry in the knowledge directory (allowed folders: ${Object.keys(SUBDIRECTORIES).join(', ')}).`);
      continue;
    }
    const expectedKind = SUBDIRECTORIES[entry.name];
    const files = (await readdir(join(directory, entry.name), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const item of files) {
      const path = `${entry.name}/${item.name}`;
      if (item.isFile() && IGNORED_FILES.has(item.name)) continue;
      if (!item.isFile() || !item.name.endsWith('.json')) {
        problems.push(`${path}: only plain .json files are allowed here (no folders, links or other file types).`);
        continue;
      }
      if (expectedKind === null) {
        problems.push(`${path}: the ${entry.name} folder is reserved and must stay empty.`);
        continue;
      }
      if (candidates.length >= MAX_FILES) {
        problems.push(`More than ${MAX_FILES} knowledge files.`);
        return candidates;
      }
      const file = await readOne(join(directory, entry.name, item.name), path, expectedKind, problems);
      if (file) candidates.push({ path, file });
    }
  }
  return candidates;
}

async function readOne(fullPath: string, path: string, expectedKind: KnowledgeFile['kind'], problems: string[]): Promise<KnowledgeFile | undefined> {
  const { size } = await stat(fullPath);
  if (size > MAX_FILE_BYTES) {
    problems.push(`${path}: larger than ${MAX_FILE_BYTES} bytes.`);
    return undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(await readFile(fullPath, 'utf8'));
  } catch {
    // intentional: JSON.parse messages can quote file content; the path is what matters
    problems.push(`${path}: not valid JSON.`);
    return undefined;
  }
  // Spec 045 D2: a gene modifier list is signed knowledge, but never CPIC knowledge. Refused by name, not as a schema error.
  if (json !== null && typeof json === 'object' && (json as { kind?: unknown }).kind === GENE_MODIFIER_LIST_KIND) {
    problems.push(`${path}: a gene modifier list never belongs in a CPIC knowledge directory; it loads from GENE_MODIFIERS_DIR.`);
    return undefined;
  }
  const parsed = knowledgeFileSchema.safeParse(json);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) problems.push(`${path}: ${issue.path.join('.') || '(file)'}: ${issue.message}`);
    return undefined;
  }
  const file = parsed.data;
  if (file.kind !== expectedKind) problems.push(`${path}: a ${file.kind} file does not belong in this folder.`);
  const expectedName = `${file.id}.json`;
  if (path.split('/')[1] !== expectedName) problems.push(`${path}: the file name must match its id (expected ${expectedName}).`);
  if (file.synthetic && file.review.status === 'reviewed') problems.push(`${path}: synthetic content can never be marked reviewed.`);
  return file;
}
