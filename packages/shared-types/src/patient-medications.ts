import { z } from 'zod';
import { drugPresentation, type DrugList, type DrugSuggestion } from './drug-list';
const uuid = z.uuid().transform((v) => v.toLowerCase());
const month = z.string().regex(/^(19|20|21)[0-9]{2}-(0[1-9]|1[0-2])$/, 'Use a year-month from 1900 to 2199 (YYYY-MM).');
const fields = {
  rxcui: z
    .string()
    .regex(/^[1-9][0-9]*$/, 'Choose a coded drug.')
    .max(16),
  listVersion: z.string().regex(/^[0-9a-f]{64}$/, 'Choose the current drug list.'),
  status: z.enum(['active', 'stopped']),
  startMonth: month.nullable(),
  stopMonth: month.nullable(),
  source: z.enum(['clinician-entered', 'patient-reported']),
};
export const patientMedicationInputSchema = z
  .strictObject({
    requestId: uuid,
    /** Absent for a new entry; corrections name the entry and the version the clinician saw. */
    entryId: uuid.optional(),
    expectedVersion: z.number().int().min(1).max(1_000_000).optional(),
    ...fields,
    startMonth: month.nullish().transform((value) => value ?? null),
    stopMonth: month.nullish().transform((value) => value ?? null),
  })
  .superRefine((input, ctx) => {
    if (Boolean(input.entryId) !== (input.expectedVersion !== undefined)) ctx.addIssue({ code: 'custom', message: 'A correction needs an entry and its current version.' });
    if (input.startMonth && input.stopMonth && input.stopMonth < input.startMonth) ctx.addIssue({ code: 'custom', path: ['stopMonth'], message: 'Stop must not precede start.' });
    if (input.status === 'active' && input.stopMonth) ctx.addIssue({ code: 'custom', path: ['stopMonth'], message: 'An active medication has no stop month.' });
  });
export type PatientMedicationInput = z.infer<typeof patientMedicationInputSchema>;
export const patientMedicationsQuerySchema = z
  .strictObject({
    entryId: uuid.optional(),
    scope: z.literal('group').optional(),
    version: z.coerce.number().int().min(1).max(1_000_000).optional(),
  })
  .superRefine((input, ctx) => {
    if (input.scope && input.entryId) ctx.addIssue({ code: 'custom', message: 'Entry reads belong to a single chart.' });
    if (input.version !== undefined && !input.entryId) ctx.addIssue({ code: 'custom', message: 'A historical version needs an entry id.' });
  });
export type PatientMedicationsQuery = z.infer<typeof patientMedicationsQuerySchema>;
export const patientMedicationDtoSchema = z.strictObject({
  id: z.uuid(),
  entryId: z.uuid(),
  patientId: z.uuid(),
  version: z.number().int().min(1),
  current: z.boolean(),
  ehrExportedAt: z.iso.datetime().optional(),
  ...fields,
  name: z.string(),
  createdAt: z.iso.datetime(),
  createdBy: z.string(),
});
export type PatientMedicationDto = z.infer<typeof patientMedicationDtoSchema>;
export const patientMedicationsDtoSchema = z.strictObject({ items: z.array(patientMedicationDtoSchema) });

/** The verified drug list's identity and source facts, without its entries: what the browser needs to record a medication (its version) and to attribute the list, now that the entries themselves stay on the server. */
export const drugListInfoSchema = z.strictObject({
  version: z.string().regex(/^[0-9a-f]{64}$/),
  rxnormRelease: z.string().min(1),
  cpicRelease: z.string().min(1),
  attribution: z.string().min(1),
  currencyNotice: z.string().min(1),
  accessedAt: z.iso.datetime(),
  prescribableSource: z.url().optional(),
});
export type DrugListInfo = z.infer<typeof drugListInfoSchema>;

/** One type-ahead suggestion: the ingredient, its display form, and the brand that matched, if one did. */
export const drugSearchSuggestionSchema = z.strictObject({
  rxcui: z
    .string()
    .regex(/^[1-9][0-9]*$/, 'Choose a coded drug.')
    .max(16),
  name: z.string().min(1).max(300),
  displayName: z.string().min(1).max(300),
  tty: z.enum(['IN', 'MIN']),
  brand: z.string().min(1).max(300).optional(),
});
export type DrugSearchSuggestion = z.infer<typeof drugSearchSuggestionSchema>;

/** `GET .../medications/drugs/search?q=`: the same two-letter minimum the ranking enforces (drug-list.ts), and a bounded limit. */
export const drugSearchQuerySchema = z.strictObject({
  q: z.string().min(2).max(300),
  limit: z.coerce.number().int().min(1).max(20).default(7),
});
export type DrugSearchQuery = z.infer<typeof drugSearchQuerySchema>;

/** `GET .../medications/drugs/:rxcui`: the patient and the code, together, as the other two-param routes name them. */
export const drugRxcuiParamSchema = z.strictObject({
  id: z.uuid(),
  rxcui: z
    .string()
    .regex(/^[1-9][0-9]*$/, 'Choose a coded drug.')
    .max(16),
});
export type DrugRxcuiParam = z.infer<typeof drugRxcuiParamSchema>;

export const drugSearchResponseSchema = z.strictObject({ list: drugListInfoSchema, items: z.array(drugSearchSuggestionSchema) });
export type DrugSearchResponse = z.infer<typeof drugSearchResponseSchema>;
export const drugResolveResponseSchema = z.strictObject({ list: drugListInfoSchema, item: drugSearchSuggestionSchema });
export type DrugResolveResponse = z.infer<typeof drugResolveResponseSchema>;
export const drugListResponseSchema = z.strictObject({ list: drugListInfoSchema });
export type DrugListResponse = z.infer<typeof drugListResponseSchema>;

/** The list's identity and source facts, without its entries. */
export function drugListInfoOf(list: DrugList): DrugListInfo {
  return {
    version: list.version,
    rxnormRelease: list.rxnormRelease,
    cpicRelease: list.cpicRelease,
    attribution: list.attribution,
    currencyNotice: list.currencyNotice,
    accessedAt: list.accessedAt,
    ...(list.prescribableSource ? { prescribableSource: list.prescribableSource } : {}),
  };
}

/** A ranked suggestion in its wire form: the display name is the Tall Man form, the brand only when it matched. */
export function drugSearchSuggestionOf({ entry, brand }: DrugSuggestion): DrugSearchSuggestion {
  return {
    rxcui: entry.rxcui,
    name: entry.name,
    displayName: drugPresentation(entry).displayName,
    tty: entry.tty,
    ...(brand ? { brand } : {}),
  };
}
