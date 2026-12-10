import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { evaluationDtoSchema, tenantFromGroups, tenantIdSchema } from '@telesphoros/shared-types';
import type { CdsGeneModifierInput, CdsParsedOrderSelect, CdsPgxGuidanceInput } from '@telesphoros/fhir-utils';
import type { CdsGuidanceResolver, CdsGuidanceResolverResult } from './cds-hooks-router.js';
import { fail, loopbackUrl, requestJson } from './client.js';

const configSchema = z.strictObject({
  mode: z.literal('stored-synthetic-cds'),
  apiBaseUrl: z.string(),
  issuer: z.string(),
  clientId: z.string().min(1),
  readers: z
    .array(
      z.strictObject({
        clinician: z.string().regex(/^Practitioner(Role)?\/[A-Za-z0-9.-]{1,64}$/),
        subject: z.string().min(1).max(128),
        tenantId: tenantIdSchema,
        token: z.string().min(1).max(16384),
      }),
    )
    .min(1)
    .max(20),
  patientBindings: z
    .array(
      z.strictObject({
        ehrPatientId: z.string().regex(/^[A-Za-z0-9.-]{1,64}$/),
        patientId: z.uuid(),
        evaluationId: z.uuid(),
      }),
    )
    .min(1)
    .max(50),
});

const zoneKRecommendationSchema = z.object({
  when: z.record(z.string(), z.string()),
  locator: z.object({
    table: z.string(),
    row: z.string(),
    column: z.string().nullable().optional(),
  }),
  verificationState: z.enum(['verified', 'unverified', 'disputed']),
  strength: z.enum(['Strong', 'Moderate', 'Optional', 'No recommendation']).nullable(),
  recommendationText: z.string().nullable(),
  implication: z.string().nullable(),
});

const zoneKGuidelineSchema = z.object({
  id: z.string().min(1),
  drug: z.string().min(1),
  rxcui: z.string().nullable(),
  guidelineVersion: z.string().min(1),
  genes: z.array(z.string().min(1)).min(1),
  context: z
    .object({
      indication: z
        .object({
          system: z.enum(['snomed', 'icd10']),
          code: z.string().min(1),
        })
        .optional(),
      population: z.enum(['adult', 'pediatric', 'all']).optional(),
    })
    .nullable(),
  externalRefs: z.array(z.object({ url: z.string().min(1) })).optional(),
  recommendations: z.array(zoneKRecommendationSchema),
});

const zoneKModifierSchema = z.object({
  rxcui: z.string().min(1),
  ingredient: z.string().min(1),
  gene: z.string().min(1),
  effect: z.enum(['inhibitor', 'inducer']),
  strength: z.enum(['strong', 'moderate']),
});

const zoneKLookupResponseSchema = z.object({
  guidelines: z.array(zoneKGuidelineSchema),
  modifiers: z.array(zoneKModifierSchema).optional(),
});

/**
 * Isolated synthetic CDS Hooks guidance resolver backed by the Telesphoros API's
 * stored `EvaluationDto` (`GET /evaluations/:id`) and Zone K ontology lookup (`GET /pgx-ontology/lookup?rxcui=...`).
 * Loopback-only, read-only, refused in production, and fail-closed on unverified/disputed/stale evaluations.
 */
export function createStoredCdsGuidanceResolver(value: unknown, now = Date.now): CdsGuidanceResolver {
  if (process.env.NODE_ENV === 'production') fail('synthetic_only');
  const config = configSchema.parse(value);
  const base = loopbackUrl(config.apiBaseUrl);
  const issuer = loopbackUrl(config.issuer);
  if (base.pathname !== '/api/v1' || base.search || issuer.search) fail('invalid_stored_endpoint');
  if (new Set(config.readers.map((r) => r.clinician)).size !== config.readers.length) fail('ambiguous_stored_reader');
  if (new Set(config.patientBindings.map((b) => b.ehrPatientId)).size !== config.patientBindings.length) fail('ambiguous_patient_binding');

  return async (parsed: CdsParsedOrderSelect): Promise<CdsGuidanceResolverResult> => {
    const binding = config.patientBindings.find((b) => b.ehrPatientId === parsed.patientId);
    if (!binding) return [];

    const reader = config.readers.find((r) => r.clinician === parsed.userId);
    if (!reader) fail('stored_reader_unavailable');

    const get = (path: string) => requestJson(`${base.href}${path}`, { token: reader.token });

    const me = z.object({ roles: z.array(z.string()) }).parse(await get('/me'));
    const claims = z
      .object({
        sub: z.string(),
        iss: z.string(),
        client_id: z.string(),
        token_use: z.literal('access'),
        exp: z.number().int(),
        'cognito:groups': z.array(z.string()),
      })
      .parse(jwt.decode(reader.token));
    const tenant = tenantFromGroups(claims['cognito:groups']);
    if (
      claims.sub !== reader.subject ||
      claims.iss !== config.issuer ||
      claims.client_id !== config.clientId ||
      !tenant.ok ||
      tenant.tenantId !== reader.tenantId ||
      !me.roles.some((role) => ['reader', 'clinician', 'reviewer'].includes(role)) ||
      claims.exp * 1000 <= now()
    ) {
      fail('stored_principal_mismatch');
    }

    const evaluation = evaluationDtoSchema.parse(await get(`/evaluations/${binding.evaluationId}`));
    if (evaluation.id !== binding.evaluationId || evaluation.patientId !== binding.patientId || evaluation.clinicalUse !== 'not-approved' || evaluation.actionable !== false) {
      fail('stored_evaluation_withheld');
    }

    const holdReason =
      evaluation.advisory.activeDisputes > 0
        ? 'cell-disputed'
        : evaluation.advisory.patientLink !== 'verified'
          ? 'patient-link-unverified'
          : !evaluation.current || evaluation.state !== 'active' || evaluation.supersededBy !== null || evaluation.disposition !== 'evaluated'
            ? (evaluation.holdCode ?? 'evaluation-held')
            : null;

    const canonicalPhenotypes = new Map<string, string>();
    for (const gs of evaluation.geneStates) {
      if (gs.state === 'canonical' && gs.phenotype) {
        canonicalPhenotypes.set(gs.gene, gs.phenotype);
      }
    }

    const uniqueRxcuis = [...new Set(parsed.orders.map((o) => o.rxcui))];
    const guidanceOut: CdsPgxGuidanceInput[] = [];

    for (const rxcui of uniqueRxcuis) {
      const lookup = zoneKLookupResponseSchema.parse(await get(`/pgx-ontology/lookup?rxcui=${encodeURIComponent(rxcui)}`));
      for (const guideline of lookup.guidelines) {
        if (guideline.rxcui !== rxcui) continue;
        const sourceUrl = guideline.externalRefs?.[0]?.url ?? `https://telesphoros.app/synthetic-zone-k/${encodeURIComponent(guideline.id)}`;
        const context = guideline.context
          ? {
              ...(guideline.context.indication ? { indication: guideline.context.indication } : {}),
              ...(guideline.context.population ? { population: guideline.context.population } : {}),
            }
          : undefined;

        if (holdReason !== null) {
          guidanceOut.push({
            rxcui,
            drug: guideline.drug,
            genes: guideline.genes,
            outcome: 'held',
            strength: null,
            recommendationText: null,
            implication: null,
            reasonCode: holdReason,
            citation: null,
            ...(context ? { context } : {}),
          });
          continue;
        }

        const missingGene = guideline.genes.some((gene) => !canonicalPhenotypes.has(gene));
        if (missingGene) {
          guidanceOut.push({
            rxcui,
            drug: guideline.drug,
            genes: guideline.genes,
            outcome: 'held',
            strength: null,
            recommendationText: null,
            implication: null,
            reasonCode: 'gene-not-resolved',
            citation: null,
            ...(context ? { context } : {}),
          });
          continue;
        }

        const cell = guideline.recommendations.find((rec) => guideline.genes.every((gene) => rec.when[gene] === canonicalPhenotypes.get(gene)));
        if (!cell) {
          guidanceOut.push({
            rxcui,
            drug: guideline.drug,
            genes: guideline.genes,
            outcome: 'no-published-recommendation',
            strength: null,
            recommendationText: null,
            implication: null,
            reasonCode: 'no-published-recommendation',
            citation: null,
            ...(context ? { context } : {}),
          });
          continue;
        }

        const citation = {
          guidelineId: guideline.id,
          guidelineVersion: guideline.guidelineVersion,
          sourceUrl,
          locator: {
            table: cell.locator.table,
            row: cell.locator.row,
            column: cell.locator.column ?? null,
          },
        };

        if (cell.verificationState !== 'verified') {
          guidanceOut.push({
            rxcui,
            drug: guideline.drug,
            genes: guideline.genes,
            outcome: 'held',
            strength: null,
            recommendationText: null,
            implication: null,
            reasonCode: cell.verificationState === 'disputed' ? 'cell-disputed' : 'out-of-review-scope',
            citation,
            ...(context ? { context } : {}),
          });
          continue;
        }

        guidanceOut.push({
          rxcui,
          drug: guideline.drug,
          genes: guideline.genes,
          outcome: cell.strength === 'No recommendation' ? 'no-published-recommendation' : 'shown',
          strength: cell.strength,
          recommendationText: cell.recommendationText,
          implication: cell.implication,
          reasonCode: cell.strength === 'No recommendation' ? 'no-published-recommendation' : null,
          citation,
          ...(context ? { context } : {}),
        });
      }
    }

    const geneModifiers: CdsGeneModifierInput[] = [];
    for (const activeRxcui of parsed.activeMedicationRxcuis) {
      const modLookup = zoneKLookupResponseSchema.parse(await get(`/pgx-ontology/lookup?rxcui=${encodeURIComponent(activeRxcui)}`));
      for (const mod of modLookup.modifiers ?? []) {
        if (mod.rxcui === activeRxcui) {
          geneModifiers.push({
            rxcui: mod.rxcui,
            ingredient: mod.ingredient,
            gene: mod.gene,
            effect: mod.effect,
            strength: mod.strength,
          });
        }
      }
    }

    if (claims.exp * 1000 <= now()) fail('stored_token_expired');
    return geneModifiers.length > 0 ? { guidance: guidanceOut, geneModifiers } : guidanceOut;
  };
}
