import { z } from 'zod';
import { canonicalDiplotype, hasAtMostThreeDecimals, hasAtMostTwoDecimals, toHundredths, toThousandths } from './diplotype';
import { cpicStrengthSchema } from './vocabulary';

/** Bump when a file's shape changes. Files declare the version they were written for. */
export const KNOWLEDGE_SCHEMA_VERSION = '1.5';
/**
 * Versions the loader still reads. A 1.2, 1.3 or 1.4 file parses and hashes identically to before;
 * 1.4 adds clinical context predicates, copy-number activity support, allele-carrier/quantitative-activity
 * maps, CPIC pair levels, and external regulatory/guideline references (spec 054).
 * 1.5 adds row-level clinical applicability predicates (per-gene activity scores, weight boundaries,
 * and explicit partial/no-result gene cells) with fail-closed disjointness validation.
 */
export const KNOWLEDGE_SCHEMA_VERSIONS = ['1.2', '1.3', '1.4', '1.5'] as const;
/**
 * Which source a cell or gene map came from. "unknown" is a draft state: a reviewed, non-synthetic file may not use it. Being listed here lets
 * a file state its source; it does not let the file into production, which accepts only the origins the backend's loader approves.
 */
export const KNOWLEDGE_ORIGINS = ['cpic', 'pharmgkb', 'pharmvar', 'dpwg', 'fda', 'unknown'] as const;
/** The origins schema 1.4 added (spec 054): a 1.2 or 1.3 file may not state one. */
const ORIGINS_14: ReadonlySet<string> = new Set(['dpwg', 'fda']);
const needs14 = (origin: string | undefined): boolean => origin !== undefined && ORIGINS_14.has(origin);
/** CPIC pair evidence levels (schema 1.4). */
export const CPIC_LEVELS = ['A', 'A/B', 'B', 'C', 'D'] as const;
/** External guideline/label cross-references (schema 1.4). */
export const EXTERNAL_REF_ORIGINS = ['fda', 'dpwg', 'cpic', 'pharmgkb'] as const;

/**
 * The license a source states for its content. "unknown" is a draft state: a reviewed, non-synthetic file may not use it.
 * "us-government-work" is a work of the US federal government, which US copyright does not cover (17 U.S.C. 105), such as the FDA's tables
 * (spec 045 P-D2); the reviewer still states `redistribution` from what the source itself says.
 */
export const KNOWLEDGE_LICENSES = ['cc0-1.0', 'cc-by-4.0', 'cc-by-sa-4.0', 'us-government-work', 'proprietary', 'unknown'] as const;
/** Whether the content may be redistributed or built into another product. "unknown" has the same limit as the license. */
export const REDISTRIBUTION_STATES = ['allowed', 'restricted', 'unknown'] as const;

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/; // everything except tab and newline
const SINGLE_LINE_CONTROL = /[\u0000-\u001f\u007f]/;

/** Short text on one line: names, terms, labels. */
const label = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !SINGLE_LINE_CONTROL.test(value), 'No control characters or line breaks.')
    .refine((value) => value === value.trim(), 'No leading or trailing spaces.');

/** Guideline wording. Kept exactly as written, so tabs and line breaks are allowed. */
const prose = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !CONTROL.test(value), 'No control characters other than tab and line break.');

export const geneSymbolSchema = z.string().regex(/^[A-Z][A-Za-z0-9-]{0,19}$/, 'A gene symbol such as CYP2C19.');
/** Drug names are stored lower case so matching never depends on how someone capitalised them. */
export const drugNameSchema = z.string().regex(/^[a-z]([a-z0-9 -]{0,58}[a-z0-9])?$/, 'A lower-case drug name.');
export const alleleNameSchema = z.string().regex(/^[A-Za-z0-9*._>:+-]{1,40}$/, 'An allele name such as *1 or *57:01 (no "/", "|" or spaces).');
const fileIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/, 'Lower-case letters, digits and dashes.');
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/, 'A lowercase hex SHA-256.');

/**
 * Standard identifiers (schema 1.3). Real content uses the real form; synthetic content must use the "syn-" form, so an
 * invented identifier can never look like, or collide with, a real one. Which form a file may use is checked against
 * `synthetic` in `requireIdentifierForm`.
 */
const IDENTIFIER_FORMS = {
  /** RxNorm concept id: digits, the same form `patient_medications.drug_rxcui` checks. */
  rxcui: { real: /^[1-9][0-9]{0,15}$/, synthetic: /^syn-rxcui-[a-z0-9][a-z0-9-]{0,39}$/ },
  /** HGNC gene id, e.g. HGNC:2625. */
  hgncId: { real: /^HGNC:[1-9][0-9]{0,6}$/, synthetic: /^syn-hgnc-[a-z0-9][a-z0-9-]{0,39}$/ },
  /** The PharmVar release the allele definitions were taken from, e.g. 6.2.1. */
  pharmvarVersion: { real: /^[0-9]{1,3}\.[0-9]{1,3}(\.[0-9]{1,3})?$/, synthetic: /^syn-pharmvar-[a-z0-9][a-z0-9.-]{0,39}$/ },
} as const;
type IdentifierField = keyof typeof IDENTIFIER_FORMS;
const identifierSchema = (field: IdentifierField) =>
  z.string().refine((value) => IDENTIFIER_FORMS[field].real.test(value) || IDENTIFIER_FORMS[field].synthetic.test(value), `Not a valid ${field}.`);
/**
 * Whether a value is an RxNorm id in either form, real or "syn-": exactly what a guideline may state as its `rxcui` (spec 039). The forms
 * stay private: `as const` does not freeze an object, and the schema reads them on every parse, so exporting them would let any consumer
 * weaken validation for the whole process.
 */
export function isRxcuiForm(value: string): boolean {
  return IDENTIFIER_FORMS.rxcui.real.test(value) || IDENTIFIER_FORMS.rxcui.synthetic.test(value);
}
const originSchema = z.enum(KNOWLEDGE_ORIGINS);

const provenanceSchema = z.strictObject({
  /** Where the content came from, e.g. "CPIC". */
  source: label(200),
  sourceUrl: z.url().refine((value) => value.startsWith('https://'), 'Use an https URL.'),
  /** The day the content was retrieved. */
  retrievedAt: z.iso.date(),
  /** The upstream release or version label, as the source states it. */
  sourceVersion: label(100),
  /** The license the source states for this content, as the reviewer read it. */
  license: z.enum(KNOWLEDGE_LICENSES),
  /** Whether this content may be redistributed or sold on inside another product. */
  redistribution: z.enum(REDISTRIBUTION_STATES),
});
export type Provenance = z.infer<typeof provenanceSchema>;

/**
 * Review sign-off. A reviewed file records WHO signed it, WHEN, and a SHA-256 of the file's content
 * (everything except this block). Change the content afterwards and the hash no longer matches, so
 * the file is rejected until someone reviews it again.
 */
/** ECDSA over NIST P-256 with SHA-256, the signature DER-encoded (what a KMS `ECC_NIST_P256` key produces). */
export const KNOWLEDGE_SIGNATURE_ALGORITHM = 'ecdsa-p256-sha256';
/**
 * ML-DSA-65 (FIPS 204), the post-quantum signature: pure, with an empty context, which is what a KMS `ML_DSA_65` key produces with
 * `ML_DSA_SHAKE_256` over a RAW message (docs/design/plans/post-quantum-readiness.md, slice B).
 */
export const KNOWLEDGE_ML_DSA_ALGORITHM = 'ml-dsa-65';
export const KNOWLEDGE_SIGNATURE_ALGORITHMS = [KNOWLEDGE_SIGNATURE_ALGORITHM, KNOWLEDGE_ML_DSA_ALGORITHM] as const;
export type KnowledgeSignatureAlgorithm = (typeof KNOWLEDGE_SIGNATURE_ALGORITHMS)[number];
/** An ML-DSA-65 signature is always 3309 bytes, so its base64 is always 4412 characters. */
const ML_DSA_65_SIGNATURE_BASE64 = 4412;
const keyIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'A short lower-case key id: letters, digits and dashes.');
const base64 = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Base64.');
/**
 * Schema 1.3: a signer's signature over the file's id and `contentSha256` (the message is built in the backend's signatures module). It sits in
 * the review block, outside the hash it signs, so adding the ML-DSA algorithm changes no file's hash. Which signers count, with which public keys
 * and which algorithms, is configured where the loader runs, never here.
 */
const signatureSchema = z.discriminatedUnion('algorithm', [
  z.strictObject({ keyId: keyIdSchema, algorithm: z.literal(KNOWLEDGE_SIGNATURE_ALGORITHM), signature: base64.max(200) }),
  z.strictObject({ keyId: keyIdSchema, algorithm: z.literal(KNOWLEDGE_ML_DSA_ALGORITHM), signature: base64.length(ML_DSA_65_SIGNATURE_BASE64) }),
]);
export type KnowledgeSignature = z.infer<typeof signatureSchema>;

const reviewSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('unreviewed') }),
  z.strictObject({
    status: z.literal('reviewed'),
    reviewedBy: label(100),
    reviewedAt: z.iso.date(),
    contentSha256: sha256Hex,
    // Up to four signers, each with an ECDSA and an ML-DSA signature while both are required (decision D3 of the post-quantum plan).
    signatures: z.array(signatureSchema).min(1).max(8).optional(),
  }),
]);
export type Review = z.infer<typeof reviewSchema>;

const envelope = {
  schemaVersion: z.enum(KNOWLEDGE_SCHEMA_VERSIONS),
  id: fileIdSchema,
  /** True for invented test content. Synthetic files are refused in production and can never be signed off. */
  synthetic: z.boolean(),
  provenance: provenanceSchema,
  review: reviewSchema,
};

function addIssue(ctx: z.RefinementCtx, path: (string | number)[], message: string): void {
  ctx.addIssue({ code: 'custom', message, path });
}

/**
 * Real content that carries a reviewer's signature must say what its license allows. Drafts and synthetic
 * files may leave either "unknown", because nothing downstream redistributes them.
 */
/** Signatures are a schema 1.3+ field; a 1.2 file keeps exactly the review block it had. */
function refuseSignaturesBefore13(file: { schemaVersion: string; review: { status: string; signatures?: unknown } }, ctx: z.RefinementCtx): void {
  if (file.schemaVersion === '1.2' && file.review.status === 'reviewed' && file.review.signatures !== undefined) {
    addIssue(ctx, ['review', 'signatures'], 'Not part of schema 1.2: declare schemaVersion "1.3" to use it.');
  }
}

function requireStatedLicense(file: { synthetic: boolean; provenance: { license: string; redistribution: string }; review: { status: string } }, ctx: z.RefinementCtx): void {
  if (file.synthetic || file.review.status !== 'reviewed') return;
  if (file.provenance.license === 'unknown') addIssue(ctx, ['provenance', 'license'], 'A reviewed file must state its license (not "unknown").');
  if (file.provenance.redistribution === 'unknown') {
    addIssue(ctx, ['provenance', 'redistribution'], 'A reviewed file must state whether it may be redistributed (not "unknown").');
  }
}

/**
 * Schema 1.3+ identifier fields are required from 1.3 onward and refused on 1.2, so a 1.2 file keeps the exact content (and hash) it
 * had. `present` lists each 1.3+ field with its path and whether the file gives it.
 */
function requireVersionedFields(file: { schemaVersion: string }, present: readonly { path: (string | number)[]; given: boolean }[], ctx: z.RefinementCtx): void {
  const hasIdentifiers = file.schemaVersion !== '1.2';
  for (const { path, given } of present) {
    if (hasIdentifiers && !given) addIssue(ctx, path, 'Required from schema 1.3.');
    if (!hasIdentifiers && given) addIssue(ctx, path, 'Not part of schema 1.2: declare schemaVersion "1.3" to use it.');
  }
}

/** Fields and mapping methods introduced in schema 1.4 are refused on 1.2 and 1.3 so earlier versions stay unchanged. */
function refuse14FieldsBefore14(file: { schemaVersion: string }, present: readonly { path: (string | number)[]; given: boolean }[], ctx: z.RefinementCtx): void {
  if (file.schemaVersion === '1.4' || file.schemaVersion === '1.5') return;
  for (const { path, given } of present) {
    if (given) addIssue(ctx, path, 'Not part of schema 1.2 or 1.3: declare schemaVersion "1.4" to use it.');
  }
}

/** Fields introduced in schema 1.5 are refused on 1.2, 1.3 and 1.4 so earlier versions stay unchanged. */
function refuse15FieldsBefore15(file: { schemaVersion: string }, present: readonly { path: (string | number)[]; given: boolean }[], ctx: z.RefinementCtx): void {
  if (file.schemaVersion === '1.5') return;
  for (const { path, given } of present) {
    if (given) addIssue(ctx, path, 'Not part of schema 1.2, 1.3 or 1.4: declare schemaVersion "1.5" to use it.');
  }
}

/** A synthetic file must use invented "syn-" identifiers; a real file must use the real form. */
function requireIdentifierForm(file: { synthetic: boolean }, field: IdentifierField, value: string | undefined, path: (string | number)[], ctx: z.RefinementCtx): void {
  if (value === undefined) return;
  const form = IDENTIFIER_FORMS[field];
  if (file.synthetic && !form.synthetic.test(value)) addIssue(ctx, path, `A synthetic file must use an invented "syn-" ${field}, never a real-form one.`);
  if (!file.synthetic && !form.real.test(value)) addIssue(ctx, path, `A non-synthetic file must use a real ${field}, not an invented "syn-" one.`);
}

/** Real content that carries a reviewer's signature must say where it came from (spec 033 K2-3). Drafts and synthetic files may say "unknown". */
function requireStatedOrigin(
  file: { synthetic: boolean; review: { status: string } },
  origins: readonly { path: (string | number)[]; origin: string | undefined }[],
  ctx: z.RefinementCtx,
): void {
  if (file.synthetic || file.review.status !== 'reviewed') return;
  for (const { path, origin } of origins) {
    if (origin === 'unknown') addIssue(ctx, path, 'A reviewed file must state the origin of its content (not "unknown").');
  }
}

/** Ranges of an activity score or quantitative enzyme activity. Bounds are explicit about being inclusive so no edge is ambiguous. */
const activityValueSchema = z.number().min(0).max(1_000_000).refine(hasAtMostTwoDecimals, 'At most two decimal places.');

const activityRangeSchema = z.strictObject({
  min: activityValueSchema,
  minInclusive: z.boolean(),
  max: activityValueSchema,
  maxInclusive: z.boolean(),
  phenotype: label(100),
});

function validateNonOverlappingRanges(
  ranges: readonly z.infer<typeof activityRangeSchema>[],
  requirePhenotype: (value: string, path: (string | number)[]) => void,
  ctx: z.RefinementCtx,
): void {
  const bounds = ranges.map((range, index) => {
    requirePhenotype(range.phenotype, ['method', 'ranges', index, 'phenotype']);
    const low = toHundredths(range.min);
    const high = toHundredths(range.max);
    if (low > high || (low === high && !(range.minInclusive && range.maxInclusive))) {
      addIssue(ctx, ['method', 'ranges', index], 'This range is empty.');
    }
    return { index, low, high, lowInclusive: range.minInclusive, highInclusive: range.maxInclusive };
  });
  // Ranges must not overlap, or one score/measurement would map to two phenotypes.
  const sorted = [...bounds].sort((a, b) => a.low - b.low || a.high - b.high);
  let widest: (typeof bounds)[number] | undefined;
  for (const range of sorted) {
    if (widest) {
      const touches = range.low < widest.high || (range.low === widest.high && range.lowInclusive && widest.highInclusive);
      if (touches) addIssue(ctx, ['method', 'ranges', range.index], 'This range overlaps another range.');
    }
    if (!widest || range.high > widest.high || (range.high === widest.high && range.highInclusive)) widest = range;
  }
}

const alleleSchema = z.strictObject({
  name: alleleNameSchema,
  /** CPIC's allele functional status, e.g. "Normal function". Free text; the tables refer to it by name. */
  function: label(100),
  /** Required when the gene is mapped by activity score. */
  activityValue: z.number().min(0).max(100).refine(hasAtMostTwoDecimals, 'At most two decimal places.').optional(),
});

/** Schema 1.4: opt-in linear copy-number activity multiplier support (e.g. CYP2D6 *1x2/*4). */
const copyNumberSupportSchema = z.strictObject({
  maxCopies: z.int().min(2).max(20),
  multiplierMethod: z.literal('linear'),
  copyableAlleles: z.array(alleleNameSchema).min(1).max(500).optional(),
});
export type CopyNumberSupportConfig = z.infer<typeof copyNumberSupportSchema>;

const methodSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('diplotype-table'),
    rows: z
      .array(z.strictObject({ diplotype: label(100), phenotype: label(100) }))
      .min(1)
      .max(5000),
  }),
  z.strictObject({
    type: z.literal('function-pair'),
    rows: z
      .array(z.strictObject({ functions: z.tuple([label(100), label(100)]), phenotype: label(100) }))
      .min(1)
      .max(500),
  }),
  z.strictObject({
    type: z.literal('activity-score'),
    ranges: z.array(activityRangeSchema).min(1).max(50),
  }),
  z.strictObject({
    type: z.literal('allele-carrier'),
    rows: z
      .array(
        z.strictObject({
          allele: alleleNameSchema,
          carrierState: z.enum(['positive', 'negative']),
          phenotype: label(100),
        }),
      )
      .min(1)
      .max(500),
  }),
  z.strictObject({
    type: z.literal('quantitative-activity'),
    unit: label(40),
    ranges: z.array(activityRangeSchema).min(1).max(50),
  }),
]);

export const geneMapFileSchema = z
  .strictObject({
    ...envelope,
    kind: z.literal('gene-phenotype-map'),
    gene: geneSymbolSchema,
    /** Schema 1.3+: the gene's HGNC id. */
    hgncId: identifierSchema('hgncId').optional(),
    /** Schema 1.3+: where this map came from. */
    origin: originSchema.optional(),
    /** Schema 1.3+: the PharmVar release the alleles were defined in. Given exactly when `alleles` is. */
    pharmvarVersion: identifierSchema('pharmvarVersion').optional(),
    /** Schema 1.4: linear copy-number activity multiplier settings for activity-score maps. */
    copyNumberSupport: copyNumberSupportSchema.optional(),
    /** Needed to turn a diplotype or carrier call into a phenotype; omitted for phenotype-only or quantitative-activity-only maps. */
    alleles: z.array(alleleSchema).min(1).max(2000).optional(),
    /** Every phenotype term this gene can have. Reported phenotypes and guideline cells may only use these. */
    phenotypes: z.array(label(100)).min(1).max(50),
    method: methodSchema.optional(),
  })
  .superRefine((file, ctx) => {
    requireStatedLicense(file, ctx);
    refuseSignaturesBefore13(file, ctx);
    requireVersionedFields(
      file,
      [
        { path: ['hgncId'], given: file.hgncId !== undefined },
        { path: ['origin'], given: file.origin !== undefined },
      ],
      ctx,
    );
    const is14Method = file.method !== undefined && (file.method.type === 'allele-carrier' || file.method.type === 'quantitative-activity');
    refuse14FieldsBefore14(
      file,
      [
        { path: ['origin'], given: needs14(file.origin) },
        { path: ['copyNumberSupport'], given: file.copyNumberSupport !== undefined },
        { path: ['method', 'type'], given: is14Method },
      ],
      ctx,
    );
    const hasIdentifiers = file.schemaVersion !== '1.2';
    if (hasIdentifiers && (file.pharmvarVersion === undefined) !== (file.alleles === undefined)) {
      addIssue(ctx, ['pharmvarVersion'], 'Give pharmvarVersion exactly when the map lists alleles.');
    }
    if (!hasIdentifiers && file.pharmvarVersion !== undefined) {
      addIssue(ctx, ['pharmvarVersion'], 'Not part of schema 1.2: declare schemaVersion "1.3" to use it.');
    }
    requireIdentifierForm(file, 'hgncId', file.hgncId, ['hgncId'], ctx);
    requireIdentifierForm(file, 'pharmvarVersion', file.pharmvarVersion, ['pharmvarVersion'], ctx);
    requireStatedOrigin(file, [{ path: ['origin'], origin: file.origin }], ctx);
    const phenotypes = new Set(file.phenotypes);
    if (phenotypes.size !== file.phenotypes.length) addIssue(ctx, ['phenotypes'], 'Phenotypes must be unique.');
    const requirePhenotype = (value: string, path: (string | number)[]) => {
      if (!phenotypes.has(value)) addIssue(ctx, path, 'This phenotype is not in the phenotypes list.');
    };

    if (file.copyNumberSupport !== undefined && file.method?.type !== 'activity-score') {
      addIssue(ctx, ['copyNumberSupport'], 'copyNumberSupport is allowed only on activity-score maps.');
    }

    if (file.method?.type === 'quantitative-activity') {
      if (file.alleles !== undefined) {
        const alleleNames = file.alleles.map((allele) => allele.name);
        if (new Set(alleleNames).size !== alleleNames.length) addIssue(ctx, ['alleles'], 'Allele names must be unique.');
      }
      validateNonOverlappingRanges(file.method.ranges, requirePhenotype, ctx);
      return;
    }

    if ((file.alleles === undefined) !== (file.method === undefined)) {
      addIssue(ctx, ['method'], 'Give both alleles and method (to map diplotypes or carrier calls) or neither (phenotype-only gene).');
      return;
    }
    if (file.alleles === undefined || file.method === undefined) return;

    const { alleles, method } = file;
    const alleleNames = alleles.map((allele) => allele.name);
    if (new Set(alleleNames).size !== alleleNames.length) addIssue(ctx, ['alleles'], 'Allele names must be unique.');

    if (method.type === 'diplotype-table') {
      const seen = new Set<string>();
      method.rows.forEach((row, index) => {
        const canonical = canonicalDiplotype(alleleNames, row.diplotype);
        if (!canonical) {
          addIssue(ctx, ['method', 'rows', index, 'diplotype'], 'Must be two known alleles written "allele/allele".');
        } else if (seen.has(canonical)) {
          addIssue(ctx, ['method', 'rows', index, 'diplotype'], 'This diplotype appears more than once (order does not matter).');
        } else seen.add(canonical);
        requirePhenotype(row.phenotype, ['method', 'rows', index, 'phenotype']);
      });
    } else if (method.type === 'function-pair') {
      const functions = new Set(alleles.map((allele) => allele.function));
      const seen = new Set<string>();
      method.rows.forEach((row, index) => {
        for (const [position, name] of row.functions.entries()) {
          if (!functions.has(name)) addIssue(ctx, ['method', 'rows', index, 'functions', position], 'No allele has this function.');
        }
        const key = JSON.stringify([...row.functions].sort());
        if (seen.has(key)) addIssue(ctx, ['method', 'rows', index, 'functions'], 'This pair appears more than once (order does not matter).');
        seen.add(key);
        requirePhenotype(row.phenotype, ['method', 'rows', index, 'phenotype']);
      });
    } else if (method.type === 'allele-carrier') {
      const known = new Set(alleleNames);
      const seen = new Set<string>();
      method.rows.forEach((row, index) => {
        if (!known.has(row.allele)) addIssue(ctx, ['method', 'rows', index, 'allele'], 'Allele is not listed in alleles.');
        const key = `${row.allele}\0${row.carrierState}`;
        if (seen.has(key)) addIssue(ctx, ['method', 'rows', index], 'Duplicate allele and carrierState.');
        seen.add(key);
        requirePhenotype(row.phenotype, ['method', 'rows', index, 'phenotype']);
      });
    } else {
      alleles.forEach((allele, index) => {
        if (allele.activityValue === undefined) addIssue(ctx, ['alleles', index, 'activityValue'], 'Every allele needs an activityValue for this method.');
      });
      if (file.copyNumberSupport?.copyableAlleles) {
        const known = new Set(alleleNames);
        const copyable = file.copyNumberSupport.copyableAlleles;
        if (new Set(copyable).size !== copyable.length) addIssue(ctx, ['copyNumberSupport', 'copyableAlleles'], 'Copyable alleles must be unique.');
        copyable.forEach((allele, index) => {
          if (!known.has(allele)) addIssue(ctx, ['copyNumberSupport', 'copyableAlleles', index], 'Allele is not listed in alleles.');
        });
      }
      validateNonOverlappingRanges(method.ranges, requirePhenotype, ctx);
    }
  });
export type GeneMapFile = z.infer<typeof geneMapFileSchema>;

/** Where the cell sits in the published guideline, so a person can find it and check it. */
const locatorSchema = z.strictObject({
  /** The table as the guideline names it, e.g. "Table 2". */
  table: label(100),
  /** The row label as printed. */
  row: label(100),
  /** The column label as printed; absent for a single-gene table. */
  column: label(100).optional(),
});
export type CellLocator = z.infer<typeof locatorSchema>;

/**
 * Whether this cell's position has been rechecked against the published source. Only `verified`
 * cells can ever be shown; `unverified` and `disputed` cells hold the result.
 */
const cellVerificationSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('unverified') }),
  z.strictObject({ state: z.literal('verified'), verifiedBy: label(100), verifiedAt: z.iso.date() }),
  z.strictObject({ state: z.literal('disputed'), note: prose(1000) }),
]);
export type CellVerification = z.infer<typeof cellVerificationSchema>;

/** Schema 1.5 numeric bound (at most 3 decimal places, compared as exact integer thousandths). */
const numericBoundSchema = z.number().min(0).max(1_000_000).refine(hasAtMostThreeDecimals, 'At most three decimal places.');

/** Schema 1.5 numeric range predicate. Explicit inclusivity flags are required for every stated bound. */
export const numericRangeSchema = z
  .strictObject({
    min: numericBoundSchema.optional(),
    minInclusive: z.boolean().optional(),
    max: numericBoundSchema.optional(),
    maxInclusive: z.boolean().optional(),
  })
  .superRefine((range, ctx) => {
    if (range.min === undefined && range.max === undefined) {
      addIssue(ctx, [], 'A numeric range must specify at least min or max.');
    }
    if (range.min !== undefined && range.minInclusive === undefined) {
      addIssue(ctx, ['minInclusive'], 'Specify minInclusive when min is set.');
    }
    if (range.min === undefined && range.minInclusive !== undefined) {
      addIssue(ctx, ['minInclusive'], 'minInclusive requires min.');
    }
    if (range.max !== undefined && range.maxInclusive === undefined) {
      addIssue(ctx, ['maxInclusive'], 'Specify maxInclusive when max is set.');
    }
    if (range.max === undefined && range.maxInclusive !== undefined) {
      addIssue(ctx, ['maxInclusive'], 'maxInclusive requires max.');
    }
    if (range.min !== undefined && range.max !== undefined) {
      const low = toThousandths(range.min);
      const high = toThousandths(range.max);
      if (low > high || (low === high && !(range.minInclusive && range.maxInclusive))) {
        addIssue(ctx, [], 'This range is empty.');
      }
    }
  });
export type NumericRange = z.infer<typeof numericRangeSchema>;

/** Schema 1.5 patient weight range in kilograms (strictly positive upper bound, <= 500 kg). */
export const weightRangeSchema = numericRangeSchema.superRefine((range, ctx) => {
  if (range.min !== undefined && range.min > 500) addIssue(ctx, ['min'], 'Weight bound must be at most 500 kg.');
  if (range.max !== undefined && (range.max <= 0 || range.max > 500)) addIssue(ctx, ['max'], 'Weight max must be > 0 and <= 500 kg.');
});

/** Schema 1.5 patient age range in years (strictly positive upper bound, <= 150 years). */
export const ageYearsRangeSchema = numericRangeSchema.superRefine((range, ctx) => {
  if (range.min !== undefined && range.min > 150) addIssue(ctx, ['min'], 'Age bound must be at most 150 years.');
  if (range.max !== undefined && (range.max <= 0 || range.max > 150)) addIssue(ctx, ['max'], 'Age max must be > 0 and <= 150 years.');
});

export const DOSE_UNITS = ['mg/day', 'g/day'] as const;
export const doseUnitSchema = z.enum(DOSE_UNITS);
export type DoseUnit = z.infer<typeof doseUnitSchema>;

export const MAX_DAILY_DOSE_MG = 100_000;
const MAX_DAILY_DOSE_MG_THOUSANDTHS = MAX_DAILY_DOSE_MG * 1000;

/** Canonicalizes a daily dose value to integer thousandths of mg/day so 1 g/day === 1000 mg/day exactly. */
export function toDailyDoseMgThousandths(value: number, unit: DoseUnit): number {
  return unit === 'g/day' ? toThousandths(value) * 1000 : toThousandths(value);
}

/** Schema 1.5 daily dose range predicate (mg/day or g/day, canonicalized to mg/day thousandths for comparison). */
export const dailyDoseRangeSchema = z
  .strictObject({
    min: numericBoundSchema.optional(),
    minInclusive: z.boolean().optional(),
    max: numericBoundSchema.optional(),
    maxInclusive: z.boolean().optional(),
    unit: doseUnitSchema,
  })
  .superRefine((range, ctx) => {
    if (range.min === undefined && range.max === undefined) {
      addIssue(ctx, [], 'A dailyDose range must specify at least min or max.');
    }
    if (range.min !== undefined && range.minInclusive === undefined) {
      addIssue(ctx, ['minInclusive'], 'Specify minInclusive when min is set.');
    }
    if (range.min === undefined && range.minInclusive !== undefined) {
      addIssue(ctx, ['minInclusive'], 'minInclusive requires min.');
    }
    if (range.max !== undefined && range.maxInclusive === undefined) {
      addIssue(ctx, ['maxInclusive'], 'Specify maxInclusive when max is set.');
    }
    if (range.max === undefined && range.maxInclusive !== undefined) {
      addIssue(ctx, ['maxInclusive'], 'maxInclusive requires max.');
    }
    if (range.min !== undefined && toDailyDoseMgThousandths(range.min, range.unit) > MAX_DAILY_DOSE_MG_THOUSANDTHS) {
      addIssue(ctx, ['min'], 'Daily dose bound must be at most 100,000 mg/day (100 g/day).');
    }
    if (range.max !== undefined) {
      const maxMg = toDailyDoseMgThousandths(range.max, range.unit);
      if (maxMg <= 0 || maxMg > MAX_DAILY_DOSE_MG_THOUSANDTHS) {
        addIssue(ctx, ['max'], 'Daily dose max must be > 0 and <= 100,000 mg/day (100 g/day).');
      }
    }
    if (range.min !== undefined && range.max !== undefined) {
      const low = toDailyDoseMgThousandths(range.min, range.unit);
      const high = toDailyDoseMgThousandths(range.max, range.unit);
      if (low > high || (low === high && !(range.minInclusive && range.maxInclusive))) {
        addIssue(ctx, [], 'This range is empty.');
      }
    }
  });
export type DailyDoseRange = z.infer<typeof dailyDoseRangeSchema>;

export const DOSE_INTENTS = ['high-initial-dose', 'low-initial-dose'] as const;
export const doseIntentSchema = z.enum(DOSE_INTENTS);
export type DoseIntent = z.infer<typeof doseIntentSchema>;

export const TREATMENT_HISTORIES = ['naive', 'continuous-tolerated-gt-3m', 'interrupted-or-prior-reaction'] as const;
export const treatmentHistorySchema = z.enum(TREATMENT_HISTORIES);
export type TreatmentHistory = z.infer<typeof treatmentHistorySchema>;

export const THERAPY_PHASES = ['loading', 'maintenance'] as const;
export const therapyPhaseSchema = z.enum(THERAPY_PHASES);
export type TherapyPhase = z.infer<typeof therapyPhaseSchema>;

/** Whether a daily dose value matches a Schema 1.5 dailyDose range across mg/day and g/day. */
export function matchesDailyDoseRange(range: DailyDoseRange, dose: { value: number; unit: DoseUnit }): boolean {
  if (!Number.isFinite(dose.value)) return false;
  const v = toDailyDoseMgThousandths(dose.value, dose.unit);
  if (range.min !== undefined) {
    const low = toDailyDoseMgThousandths(range.min, range.unit);
    if (v < low || (v === low && !range.minInclusive)) return false;
  }
  if (range.max !== undefined) {
    const high = toDailyDoseMgThousandths(range.max, range.unit);
    if (v > high || (v === high && !range.maxInclusive)) return false;
  }
  return true;
}

/** Whether two Schema 1.5 dailyDose ranges share at least one dose value (canonicalized to mg/day thousandths). */
export function dailyDoseRangesOverlap(a: DailyDoseRange, b: DailyDoseRange): boolean {
  const aLow = a.min === undefined ? -Infinity : toDailyDoseMgThousandths(a.min, a.unit);
  const aLowInc = a.min === undefined ? true : Boolean(a.minInclusive);
  const aHigh = a.max === undefined ? Infinity : toDailyDoseMgThousandths(a.max, a.unit);
  const aHighInc = a.max === undefined ? true : Boolean(a.maxInclusive);

  const bLow = b.min === undefined ? -Infinity : toDailyDoseMgThousandths(b.min, b.unit);
  const bLowInc = b.min === undefined ? true : Boolean(b.minInclusive);
  const bHigh = b.max === undefined ? Infinity : toDailyDoseMgThousandths(b.max, b.unit);
  const bHighInc = b.max === undefined ? true : Boolean(b.maxInclusive);

  const low = Math.max(aLow, bLow);
  const lowInc = aLow === bLow ? aLowInc && bLowInc : aLow > bLow ? aLowInc : bLowInc;
  const high = Math.min(aHigh, bHigh);
  const highInc = aHigh === bHigh ? aHighInc && bHighInc : aHigh < bHigh ? aHighInc : bHighInc;

  if (low < high) return true;
  if (low === high) return lowInc && highInc;
  return false;
}

const exactActivityScoreSchema = z
  .strictObject({
    exact: z.array(numericBoundSchema).min(1).max(20),
  })
  .superRefine((pred, ctx) => {
    const seen = new Set<number>();
    pred.exact.forEach((value, index) => {
      const key = toThousandths(value);
      if (seen.has(key)) addIssue(ctx, ['exact', index], 'Duplicate activity score value.');
      seen.add(key);
    });
  });

/** Schema 1.5 per-gene activity score predicate: either an explicit list of exact scores or a numeric range. */
export const activityScorePredicateSchema = z.union([exactActivityScoreSchema, numericRangeSchema]);
export type ActivityScorePredicate = z.infer<typeof activityScorePredicateSchema>;

export const GENE_PRESENCE_STATES = ['result', 'no-result'] as const;
export const genePresenceSchema = z.enum(GENE_PRESENCE_STATES);
export type GenePresence = z.infer<typeof genePresenceSchema>;

/** Schema 1.5 row-level clinical applicability predicates (activity scores, age/weight/dose bounds, treatment history, therapy phase, alternatives, and explicit partial/no-result genes). */
export const rowPredicatesSchema = z
  .strictObject({
    activityScores: z.record(geneSymbolSchema, activityScorePredicateSchema).optional(),
    ageYears: ageYearsRangeSchema.optional(),
    weightKg: weightRangeSchema.optional(),
    doseIntent: doseIntentSchema.optional(),
    dailyDose: dailyDoseRangeSchema.optional(),
    treatmentHistory: treatmentHistorySchema.optional(),
    therapyPhase: therapyPhaseSchema.optional(),
    alternativesAvailable: z.boolean().optional(),
    genePresence: z.record(geneSymbolSchema, genePresenceSchema).optional(),
  })
  .superRefine((pred, ctx) => {
    const hasActivity = pred.activityScores !== undefined && Object.keys(pred.activityScores).length > 0;
    const hasPresence = pred.genePresence !== undefined && Object.keys(pred.genePresence).length > 0;
    const hasClinical =
      pred.ageYears !== undefined ||
      pred.weightKg !== undefined ||
      pred.doseIntent !== undefined ||
      pred.dailyDose !== undefined ||
      pred.treatmentHistory !== undefined ||
      pred.therapyPhase !== undefined ||
      pred.alternativesAvailable !== undefined;
    if (pred.activityScores !== undefined && !hasActivity) addIssue(ctx, ['activityScores'], 'activityScores cannot be empty.');
    if (pred.genePresence !== undefined && !hasPresence) addIssue(ctx, ['genePresence'], 'genePresence cannot be empty.');
    if (!hasActivity && !hasClinical && !hasPresence) {
      addIssue(ctx, [], 'whenPredicates must specify at least one predicate.');
    }
  });
export type RowPredicates = z.infer<typeof rowPredicatesSchema>;

/** Whether a numeric value falls within a Schema 1.5 numeric range using exact integer thousandths. */
export function matchesNumericRange(range: NumericRange, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const v = toThousandths(value);
  if (range.min !== undefined) {
    const low = toThousandths(range.min);
    if (v < low || (v === low && !range.minInclusive)) return false;
  }
  if (range.max !== undefined) {
    const high = toThousandths(range.max);
    if (v > high || (v === high && !range.maxInclusive)) return false;
  }
  return true;
}

/** Whether two Schema 1.5 numeric ranges share at least one point (exact thousandths). */
export function numericRangesOverlap(a: NumericRange, b: NumericRange): boolean {
  const aLow = a.min === undefined ? -Infinity : toThousandths(a.min);
  const aLowInc = a.min === undefined ? true : Boolean(a.minInclusive);
  const aHigh = a.max === undefined ? Infinity : toThousandths(a.max);
  const aHighInc = a.max === undefined ? true : Boolean(a.maxInclusive);

  const bLow = b.min === undefined ? -Infinity : toThousandths(b.min);
  const bLowInc = b.min === undefined ? true : Boolean(b.minInclusive);
  const bHigh = b.max === undefined ? Infinity : toThousandths(b.max);
  const bHighInc = b.max === undefined ? true : Boolean(b.maxInclusive);

  // Intersection lower bound is max(aLow, bLow)
  const low = Math.max(aLow, bLow);
  const lowInc = aLow === bLow ? aLowInc && bLowInc : aLow > bLow ? aLowInc : bLowInc;
  // Intersection upper bound is min(aHigh, bHigh)
  const high = Math.min(aHigh, bHigh);
  const highInc = aHigh === bHigh ? aHighInc && bHighInc : aHigh < bHigh ? aHighInc : bHighInc;

  if (low < high) return true;
  if (low === high) return lowInc && highInc;
  return false;
}

/** Whether an activity score matches a Schema 1.5 activity-score predicate. */
export function matchesActivityScorePredicate(predicate: ActivityScorePredicate, score: number): boolean {
  if (!Number.isFinite(score)) return false;
  if ('exact' in predicate) {
    const target = toThousandths(score);
    return predicate.exact.some((candidate) => toThousandths(candidate) === target);
  }
  return matchesNumericRange(predicate, score);
}

/** Whether two Schema 1.5 activity-score predicates can match the same numeric score. */
export function activityScorePredicatesOverlap(a: ActivityScorePredicate, b: ActivityScorePredicate): boolean {
  if ('exact' in a && 'exact' in b) {
    const setA = new Set(a.exact.map(toThousandths));
    return b.exact.some((value) => setA.has(toThousandths(value)));
  }
  if ('exact' in a) return a.exact.some((value) => matchesNumericRange(b as NumericRange, value));
  if ('exact' in b) return b.exact.some((value) => matchesNumericRange(a as NumericRange, value));
  return numericRangesOverlap(a, b);
}

const recommendationRowSchema = z.strictObject({
  /** The phenotype of each gene this cell applies to. Exactly the guideline's genes (unless marked no-result in schema 1.5). */
  when: z.record(geneSymbolSchema, label(100)),
  /** Schema 1.5: optional row-level clinical applicability predicates (activity scores, weight, partial/no-result genes). */
  whenPredicates: rowPredicatesSchema.optional(),
  locator: locatorSchema,
  verification: cellVerificationSchema,
  strength: cpicStrengthSchema,
  /** The guideline's wording, kept exactly. The engine never rewrites it. */
  recommendationText: prose(4000),
  implication: prose(2000).optional(),
  /** Schema 1.3: which source this cell came from, so a package can show which rows are CC0. */
  origin: originSchema.optional(),
});
export type RecommendationRow = z.infer<typeof recommendationRowSchema>;

/**
 * Schema 1.3: a combination of phenotypes the guideline's table does not address, signed with the rest of the file. The production loader
 * refuses a guideline unless every combination of its genes' phenotypes is a cell or one of these (audit DATA-01); the engine still holds
 * such a result as `knowledge-gap`, because nothing published says what to do.
 */
const notCoveredSchema = z.strictObject({
  when: z.record(geneSymbolSchema, label(100)),
  /** Schema 1.5: optional row-level predicates for an uncovered sub-region (e.g. weight or activity-score gap). */
  whenPredicates: rowPredicatesSchema.optional(),
  /** Why the table does not address it, for the reviewer who signs the file. */
  note: prose(1000),
});
export type NotCovered = z.infer<typeof notCoveredSchema>;

/** Schema 1.4+ clinical context predicates so drugs with indication/population/route/weight/dose/history-specific tables stay unambiguous. */
export const guidelineContextSchema = z
  .strictObject({
    indication: z
      .strictObject({
        system: z.enum(['snomed', 'icd10']),
        code: z.string().regex(/^[A-Za-z0-9.-]{1,32}$/, 'A SNOMED or ICD-10 code.'),
        label: label(120),
      })
      .optional(),
    population: z.enum(['adult', 'pediatric', 'all']).optional(),
    route: z.array(label(40)).min(1).max(10).optional(),
    /** Schema 1.5: optional patient age range (years) scoping this guideline table. */
    ageYears: ageYearsRangeSchema.optional(),
    /** Schema 1.5: optional patient weight range (kg) scoping this guideline table. */
    weightKg: weightRangeSchema.optional(),
    /** Schema 1.5: optional initial-dose intent scoping this guideline table (e.g. tricyclics). */
    doseIntent: doseIntentSchema.optional(),
    /** Schema 1.5: optional total daily dose range (mg/day or g/day) scoping this guideline table. */
    dailyDose: dailyDoseRangeSchema.optional(),
    /** Schema 1.5: optional prior treatment exposure history scoping this guideline table. */
    treatmentHistory: treatmentHistorySchema.optional(),
    /** Schema 1.5: optional therapy phase (loading vs maintenance) scoping this guideline table. */
    therapyPhase: therapyPhaseSchema.optional(),
    /** Schema 1.5: optional availability of therapeutic alternatives scoping this guideline table. */
    alternativesAvailable: z.boolean().optional(),
  })
  .refine(
    (context) =>
      context.indication !== undefined ||
      context.population !== undefined ||
      context.route !== undefined ||
      context.ageYears !== undefined ||
      context.weightKg !== undefined ||
      context.doseIntent !== undefined ||
      context.dailyDose !== undefined ||
      context.treatmentHistory !== undefined ||
      context.therapyPhase !== undefined ||
      context.alternativesAvailable !== undefined,
    'Context must specify at least one predicate.',
  );
export type GuidelineContext = z.infer<typeof guidelineContextSchema>;

/** Whether two file-level clinical contexts can match the same patient/prescription simultaneously. */
export function guidelineContextsOverlap(a?: GuidelineContext, b?: GuidelineContext): boolean {
  if (!a || !b) return true;
  if (a.population && a.population !== 'all' && b.population && b.population !== 'all' && a.population !== b.population) return false;
  if (a.indication && b.indication) {
    if (a.indication.system !== b.indication.system || a.indication.code.trim().toLowerCase() !== b.indication.code.trim().toLowerCase()) {
      return false;
    }
  }
  if (a.route && b.route) {
    const routesA = new Set(a.route.map((r) => r.trim().toLowerCase()));
    if (!b.route.some((r) => routesA.has(r.trim().toLowerCase()))) return false;
  }
  if (a.ageYears && b.ageYears && !numericRangesOverlap(a.ageYears, b.ageYears)) return false;
  if (a.weightKg && b.weightKg && !numericRangesOverlap(a.weightKg, b.weightKg)) return false;
  if (a.doseIntent !== undefined && b.doseIntent !== undefined && a.doseIntent !== b.doseIntent) return false;
  if (a.dailyDose && b.dailyDose && !dailyDoseRangesOverlap(a.dailyDose, b.dailyDose)) return false;
  if (a.treatmentHistory !== undefined && b.treatmentHistory !== undefined && a.treatmentHistory !== b.treatmentHistory) return false;
  if (a.therapyPhase !== undefined && b.therapyPhase !== undefined && a.therapyPhase !== b.therapyPhase) return false;
  if (a.alternativesAvailable !== undefined && b.alternativesAvailable !== undefined && a.alternativesAvailable !== b.alternativesAvailable) return false;
  return true;
}

/** Whether two Schema 1.5 rows (or notCovered markers) can match the same patient simultaneously. */
export function rowPredicatesOverlap(
  genes: readonly string[],
  a: { when: Readonly<Record<string, string>>; whenPredicates?: RowPredicates },
  b: { when: Readonly<Record<string, string>>; whenPredicates?: RowPredicates },
): boolean {
  for (const gene of genes) {
    const presA = a.whenPredicates?.genePresence?.[gene] ?? 'result';
    const presB = b.whenPredicates?.genePresence?.[gene] ?? 'result';
    if (presA !== presB) return false;
    if (presA === 'result') {
      if (a.when[gene] !== b.when[gene]) return false;
      const scoreA = a.whenPredicates?.activityScores?.[gene];
      const scoreB = b.whenPredicates?.activityScores?.[gene];
      if (scoreA && scoreB && !activityScorePredicatesOverlap(scoreA, scoreB)) return false;
    }
  }
  const pA = a.whenPredicates;
  const pB = b.whenPredicates;
  if (pA?.ageYears && pB?.ageYears && !numericRangesOverlap(pA.ageYears, pB.ageYears)) return false;
  if (pA?.weightKg && pB?.weightKg && !numericRangesOverlap(pA.weightKg, pB.weightKg)) return false;
  if (pA?.doseIntent !== undefined && pB?.doseIntent !== undefined && pA.doseIntent !== pB.doseIntent) return false;
  if (pA?.dailyDose && pB?.dailyDose && !dailyDoseRangesOverlap(pA.dailyDose, pB.dailyDose)) return false;
  if (pA?.treatmentHistory !== undefined && pB?.treatmentHistory !== undefined && pA.treatmentHistory !== pB.treatmentHistory) return false;
  if (pA?.therapyPhase !== undefined && pB?.therapyPhase !== undefined && pA.therapyPhase !== pB.therapyPhase) return false;
  if (pA?.alternativesAvailable !== undefined && pB?.alternativesAvailable !== undefined && pA.alternativesAvailable !== pB.alternativesAvailable) return false;
  return true;
}

const externalRefSchema = z.strictObject({
  origin: z.enum(EXTERNAL_REF_ORIGINS),
  label: label(120),
  url: z.url().refine((value) => value.startsWith('https://'), 'Use an https URL.'),
});
export type ExternalRef = z.infer<typeof externalRefSchema>;

export const guidelineFileSchema = z
  .strictObject({
    ...envelope,
    kind: z.literal('guideline'),
    /** Version of the guideline as its publisher states it, recorded on every result. */
    guidelineVersion: label(50),
    title: label(200),
    drug: drugNameSchema,
    /** Schema 1.3+: the drug's RxNorm ingredient id. One per file, because a file covers one drug. */
    rxcui: identifierSchema('rxcui').optional(),
    /** Schema 1.4: CPIC gene-drug pair evidence level. */
    cpicLevel: z.enum(CPIC_LEVELS).optional(),
    /** Schema 1.4: clinical context predicates (indication, population, route). */
    context: guidelineContextSchema.optional(),
    /** Schema 1.4: cross-references to FDA PGx tables, DPWG guidelines, or source publications. */
    externalRefs: z.array(externalRefSchema).min(1).max(20).optional(),
    /** The genes this guideline's table is read by: one for a single-gene table, several for a combined table. */
    genes: z.array(geneSymbolSchema).min(1).max(4),
    /**
     * Ids of single-gene guidelines (same drug, a subset of these genes) that this combined table
     * replaces. They are never shown on their own: if this table cannot be applied, the drug's result
     * is held, with no fallback to a narrower row.
     */
    supersedes: z.array(fileIdSchema).max(10),
    recommendations: z.array(recommendationRowSchema).min(1).max(500),
    notCovered: z.array(notCoveredSchema).min(1).max(500).optional(),
  })
  .superRefine((file, ctx) => {
    requireStatedLicense(file, ctx);
    refuseSignaturesBefore13(file, ctx);
    requireVersionedFields(
      file,
      [
        { path: ['rxcui'], given: file.rxcui !== undefined },
        ...file.recommendations.map((row, index) => ({ path: ['recommendations', index, 'origin'], given: row.origin !== undefined })),
      ],
      ctx,
    );
    refuse14FieldsBefore14(
      file,
      [
        { path: ['cpicLevel'], given: file.cpicLevel !== undefined },
        { path: ['context'], given: file.context !== undefined },
        { path: ['externalRefs'], given: file.externalRefs !== undefined },
        ...file.recommendations.map((row, index) => ({ path: ['recommendations', index, 'origin'], given: needs14(row.origin) })),
      ],
      ctx,
    );
    refuse15FieldsBefore15(
      file,
      [
        { path: ['context', 'ageYears'], given: file.context?.ageYears !== undefined },
        { path: ['context', 'weightKg'], given: file.context?.weightKg !== undefined },
        { path: ['context', 'doseIntent'], given: file.context?.doseIntent !== undefined },
        { path: ['context', 'dailyDose'], given: file.context?.dailyDose !== undefined },
        { path: ['context', 'treatmentHistory'], given: file.context?.treatmentHistory !== undefined },
        { path: ['context', 'therapyPhase'], given: file.context?.therapyPhase !== undefined },
        { path: ['context', 'alternativesAvailable'], given: file.context?.alternativesAvailable !== undefined },
        ...file.recommendations.map((row, index) => ({ path: ['recommendations', index, 'whenPredicates'], given: row.whenPredicates !== undefined })),
        ...(file.notCovered ?? []).map((gap, index) => ({ path: ['notCovered', index, 'whenPredicates'], given: gap.whenPredicates !== undefined })),
      ],
      ctx,
    );
    requireIdentifierForm(file, 'rxcui', file.rxcui, ['rxcui'], ctx);
    requireStatedOrigin(
      file,
      file.recommendations.map((row, index) => ({ path: ['recommendations', index, 'origin'], origin: row.origin })),
      ctx,
    );
    // Optional in 1.3+, so not a requireVersionedFields field: absent means every combination has a cell.
    if (file.schemaVersion === '1.2' && file.notCovered !== undefined) {
      addIssue(ctx, ['notCovered'], 'Not part of schema 1.2: declare schemaVersion "1.3" to use it.');
    }
    if (new Set(file.genes).size !== file.genes.length) addIssue(ctx, ['genes'], 'Genes must be unique.');
    if (new Set(file.supersedes).size !== file.supersedes.length) addIssue(ctx, ['supersedes'], 'Ids must be unique.');
    if (file.supersedes.includes(file.id)) addIssue(ctx, ['supersedes'], 'A guideline cannot supersede itself.');
    const wanted = [...file.genes].sort();
    const wantedSet = new Set(wanted);

    if (file.schemaVersion !== '1.5') {
      const seen = new Set<string>();
      file.recommendations.forEach((row, index) => {
        const given = Object.keys(row.when).sort();
        if (given.length !== wanted.length || given.some((gene, position) => gene !== wanted[position])) {
          addIssue(ctx, ['recommendations', index, 'when'], "A cell must give a phenotype for exactly this guideline's genes.");
          return;
        }
        const key = JSON.stringify(wanted.map((gene) => row.when[gene]));
        if (seen.has(key)) addIssue(ctx, ['recommendations', index, 'when'], 'This combination of phenotypes appears more than once.');
        seen.add(key);
      });
      const marked = new Set<string>();
      file.notCovered?.forEach((gap, index) => {
        const given = Object.keys(gap.when).sort();
        if (given.length !== wanted.length || given.some((gene, position) => gene !== wanted[position])) {
          addIssue(ctx, ['notCovered', index, 'when'], "A marker must give a phenotype for exactly this guideline's genes.");
          return;
        }
        const key = JSON.stringify(wanted.map((gene) => gap.when[gene]));
        if (seen.has(key)) addIssue(ctx, ['notCovered', index, 'when'], 'This combination has a cell; it cannot also be marked not covered.');
        else if (marked.has(key)) addIssue(ctx, ['notCovered', index, 'when'], 'This combination of phenotypes appears more than once.');
        marked.add(key);
      });
      return;
    }

    // Schema 1.5 validation: explicit when/genePresence partition + pairwise disjointness across row predicates.
    const validateEntryGenes = (
      entry: { when: Readonly<Record<string, string>>; whenPredicates?: RowPredicates },
      root: 'recommendations' | 'notCovered',
      index: number,
    ): boolean => {
      let ok = true;
      const presence = entry.whenPredicates?.genePresence ?? {};
      const scores = entry.whenPredicates?.activityScores ?? {};
      for (const gene of Object.keys(entry.when)) {
        if (!wantedSet.has(gene)) {
          addIssue(ctx, [root, index, 'when', gene], `Gene "${gene}" is not in this guideline's genes.`);
          ok = false;
        }
      }
      for (const gene of Object.keys(presence)) {
        if (!wantedSet.has(gene)) {
          addIssue(ctx, [root, index, 'whenPredicates', 'genePresence', gene], `Gene "${gene}" is not in this guideline's genes.`);
          ok = false;
        }
      }
      for (const gene of Object.keys(scores)) {
        if (!wantedSet.has(gene)) {
          addIssue(ctx, [root, index, 'whenPredicates', 'activityScores', gene], `Gene "${gene}" is not in this guideline's genes.`);
          ok = false;
        } else if (presence[gene] === 'no-result') {
          addIssue(ctx, [root, index, 'whenPredicates', 'activityScores', gene], `A gene marked no-result cannot also state an activityScore predicate.`);
          ok = false;
        }
      }
      for (const gene of wanted) {
        const isNoResult = presence[gene] === 'no-result';
        const hasPhenotype = entry.when[gene] !== undefined;
        if (isNoResult && hasPhenotype) {
          addIssue(ctx, [root, index, 'when', gene], `A gene marked no-result cannot also give a phenotype in when.`);
          ok = false;
        } else if (!isNoResult && !hasPhenotype) {
          addIssue(
            ctx,
            [root, index, 'when'],
            root === 'recommendations'
              ? 'A cell must give a phenotype for every guideline gene not marked no-result.'
              : 'A marker must give a phenotype for every guideline gene not marked no-result.',
          );
          ok = false;
        }
      }
      return ok;
    };

    const validRecs: { when: Readonly<Record<string, string>>; whenPredicates?: RowPredicates }[] = [];
    file.recommendations.forEach((row, index) => {
      if (!validateEntryGenes(row, 'recommendations', index)) return;
      if (validRecs.some((prior) => rowPredicatesOverlap(wanted, prior, row))) {
        addIssue(ctx, ['recommendations', index, 'when'], 'This row overlaps another row for the same clinical predicates.');
      }
      validRecs.push(row);
    });
    const validGaps: { when: Readonly<Record<string, string>>; whenPredicates?: RowPredicates }[] = [];
    file.notCovered?.forEach((gap, index) => {
      if (!validateEntryGenes(gap, 'notCovered', index)) return;
      if (validRecs.some((rec) => rowPredicatesOverlap(wanted, rec, gap))) {
        addIssue(ctx, ['notCovered', index, 'when'], 'This combination overlaps a recommendation row; it cannot also be marked not covered.');
      } else if (validGaps.some((prior) => rowPredicatesOverlap(wanted, prior, gap))) {
        addIssue(ctx, ['notCovered', index, 'when'], 'This notCovered marker overlaps another notCovered marker.');
      }
      validGaps.push(gap);
    });
  });
export type GuidelineFile = z.infer<typeof guidelineFileSchema>;

export const knowledgeFileSchema = z.discriminatedUnion('kind', [geneMapFileSchema, guidelineFileSchema]);
export type KnowledgeFile = z.infer<typeof knowledgeFileSchema>;

/** The one file kind a CPIC knowledge directory may never hold: it loads from its own directory (spec 045 D2). */
export const GENE_MODIFIER_LIST_KIND = 'gene-modifier-list';
/** Where a gene modifier list came from. "unknown" is a draft state: a reviewed, non-synthetic list may not use it. */
export const GENE_MODIFIER_ORIGINS = ['fda', 'unknown'] as const;
/** What the ingredient does to the protein the gene encodes. */
export const GENE_MODIFIER_EFFECTS = ['inhibitor', 'inducer'] as const;
/**
 * The strength as the source labels it. Weak modifiers are not listed at all (spec 045 P-D4), so a list cannot carry one by mistake;
 * listing them would be a schema change.
 */
export const GENE_MODIFIER_STRENGTHS = ['strong', 'moderate'] as const;

/** Where the entry sits in the source, so a person can find it and check it. */
const modifierLocatorSchema = z.strictObject({
  /** The table as the source names it. */
  table: label(200),
  /** The row or entry as printed, when the table has one. */
  row: label(200).optional(),
});
export type GeneModifierLocator = z.infer<typeof modifierLocatorSchema>;

const geneModifierEntrySchema = z.strictObject({
  /** The ingredient as the source names it, lower case. Shown in the notice; matching never uses it. */
  ingredient: drugNameSchema,
  /** The ingredient's RxNorm id (term type IN, which the reviewer confirms). The only thing a medication is matched by (spec 045 D3). */
  rxcui: identifierSchema('rxcui'),
  /** The gene whose protein the ingredient affects, as the guidelines name it, e.g. SLCO1B1 for OATP1B1. */
  gene: geneSymbolSchema,
  hgncId: identifierSchema('hgncId'),
  effect: z.enum(GENE_MODIFIER_EFFECTS),
  strength: z.enum(GENE_MODIFIER_STRENGTHS),
  locator: modifierLocatorSchema,
});
export type GeneModifierEntry = z.infer<typeof geneModifierEntrySchema>;

/**
 * Spec 045 D2: the medications a source lists as strong or moderate inhibitors or inducers of a gene's protein, one entry per ingredient
 * and gene. It is signed knowledge like every other file, but it is not a CPIC file: it never sits in a CPIC knowledge directory, and no
 * guideline cell reads it. Written for schema 1.3 only, so it always carries identifiers and can carry signatures.
 */
export const geneModifierListFileSchema = z
  .strictObject({
    ...envelope,
    schemaVersion: z.literal('1.3'),
    kind: z.literal(GENE_MODIFIER_LIST_KIND),
    origin: z.enum(GENE_MODIFIER_ORIGINS),
    entries: z.array(geneModifierEntrySchema).min(1).max(2000),
  })
  .superRefine((file, ctx) => {
    requireStatedLicense(file, ctx);
    requireStatedOrigin(file, [{ path: ['origin'], origin: file.origin }], ctx);
    const pairs = new Set<string>();
    const ingredientOf = new Map<string, string>();
    const hgncOf = new Map<string, string>();
    const geneOf = new Map<string, string>();
    file.entries.forEach((entry, index) => {
      requireIdentifierForm(file, 'rxcui', entry.rxcui, ['entries', index, 'rxcui'], ctx);
      requireIdentifierForm(file, 'hgncId', entry.hgncId, ['entries', index, 'hgncId'], ctx);
      // One ingredient and gene, one entry: two would leave the notice to pick an effect or a strength.
      const pair = `${entry.rxcui}\0${entry.gene}`;
      if (pairs.has(pair)) addIssue(ctx, ['entries', index], 'This ingredient is already listed for this gene.');
      pairs.add(pair);
      const ingredient = ingredientOf.get(entry.rxcui);
      if (ingredient === undefined) ingredientOf.set(entry.rxcui, entry.ingredient);
      else if (ingredient !== entry.ingredient) addIssue(ctx, ['entries', index, 'ingredient'], 'This RxNorm id is listed under another ingredient name.');
      const hgnc = hgncOf.get(entry.gene);
      if (hgnc === undefined) hgncOf.set(entry.gene, entry.hgncId);
      else if (hgnc !== entry.hgncId) addIssue(ctx, ['entries', index, 'hgncId'], 'This gene is listed with another HGNC id.');
      const gene = geneOf.get(entry.hgncId);
      if (gene === undefined) geneOf.set(entry.hgncId, entry.gene);
      else if (gene !== entry.gene) addIssue(ctx, ['entries', index, 'gene'], 'This HGNC id is listed under another gene.');
    });
  });
export type GeneModifierListFile = z.infer<typeof geneModifierListFileSchema>;

/** Every file a reviewer hashes and signs: the CPIC kinds and the gene modifier list. Only the CLI's `hash` and `sign` read files this way. */
export const signableKnowledgeFileSchema = z.discriminatedUnion('kind', [geneMapFileSchema, guidelineFileSchema, geneModifierListFileSchema]);
export type SignableKnowledgeFile = z.infer<typeof signableKnowledgeFileSchema>;
