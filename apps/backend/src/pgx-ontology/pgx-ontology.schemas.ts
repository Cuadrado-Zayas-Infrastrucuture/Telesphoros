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
    therapeuticClass: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[a-z0-9-]+$/)
      .optional(),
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
