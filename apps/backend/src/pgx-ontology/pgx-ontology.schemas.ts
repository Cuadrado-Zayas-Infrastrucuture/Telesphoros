import { isRxcuiForm } from '@telesphoros/cpic-schema';
import { z } from 'zod';

export const pgxOntologyLookupQuerySchema = z
  .strictObject({
    gene: z
      .string()
      .trim()
      .min(1)
      .max(20)
      .regex(/^[A-Za-z0-9-]+$/)
      .optional(),
    drug: z.string().trim().min(1).max(60).optional(),
    rxcui: z
      .string()
      .trim()
      .refine((value) => isRxcuiForm(value), 'Not a valid rxcui.')
      .optional(),
    therapeuticClass: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[a-z0-9-]+$/)
      .optional(),
    indicationSystem: z.enum(['snomed', 'icd10']).optional(),
    indicationCode: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9.-]+$/)
      .optional(),
    population: z.enum(['adult', 'pediatric', 'all']).optional(),
    route: z.string().trim().min(1).max(40).optional(),
    phenotype: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export type PgxOntologyLookupQuery = z.infer<typeof pgxOntologyLookupQuerySchema>;
