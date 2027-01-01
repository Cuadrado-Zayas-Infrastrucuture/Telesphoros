import { z } from 'zod';
import { patientLabelSchema } from './patient';
import { patientDemographicsInputSchema } from './patient-demographics';

const uuid = z.uuid().transform((v) => v.toLowerCase());
const id = z.string().regex(/^[A-Za-z0-9.-]{1,64}$/);
const version = z.number().int().positive().max(1_000_000);
// Local synthetic file sources only. Never dereference this namespace or fold case in its path or logical IDs.
export const ehrSourceSchema = z.strictObject({
  synthetic: z.literal(true),
  endpoint: z
    .string()
    .max(400)
    .regex(/^https:\/\/synthetic\.example(?:\/[A-Za-z0-9_-]+)+$/),
  patient: id,
});
export const ehrLookupResultSchema = z.union([
  z.strictObject({ patientId: uuid.nullable() }),
  z.strictObject({ patientId: uuid, mergedInto: uuid, linkId: uuid, mergeDecisionId: uuid }),
]);
const replacement = z.strictObject({ patientId: uuid, version, linkId: uuid, mergeDecisionId: uuid });
export const ehrConfirmSchema = z.strictObject({
  source: ehrSourceSchema,
  identity: patientDemographicsInputSchema.pick({ givenName: true, familyName: true, dateOfBirth: true }),
  target: z.union([z.strictObject({ label: patientLabelSchema }), z.strictObject({ patientId: uuid, version, replace: replacement.optional() })]),
});
export const ehrLinkSchema = z.strictObject({ patientId: uuid, linkId: uuid, version });
const name = z.string().trim().min(1).max(200);
const order = z.strictObject({
  id,
  rxcui: z.string().regex(/^[1-9][0-9]{0,15}$/),
  name,
  display: name.optional(),
  status: z.literal('active'),
  intent: z.literal('order'),
  doNotPerform: z.literal(false).optional(),
});
export const ehrImportSchema = ehrLinkSchema.extend({
  source: ehrSourceSchema,
  requestId: uuid,
  listVersion: z.string().regex(/^[0-9a-f]{64}$/),
  exportedAt: z.iso.datetime({ offset: true }),
  orders: z
    .array(order)
    .min(1)
    .max(30)
    .refine((items) => new Set(items.map((i) => i.rxcui)).size === items.length && new Set(items.map((i) => i.id)).size === items.length, 'Resolve duplicate orders first.'),
});
export const ehrImportResultSchema = z.strictObject({ added: z.number().int().min(1).max(30), replayed: z.boolean() });
export type EhrSource = z.infer<typeof ehrSourceSchema>;
export type EhrConfirm = z.infer<typeof ehrConfirmSchema>;
export type EhrLink = z.infer<typeof ehrLinkSchema>;
export type EhrImport = z.infer<typeof ehrImportSchema>;
