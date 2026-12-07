import express, { type NextFunction, type Request, type Response } from 'express';
import {
  buildCdsHooksOrderSelectResponse,
  CDS_HOOKS_ORDER_SELECT_SERVICE,
  parseCdsHooksOrderSelectRequest,
  type CdsParsedOrderSelect,
  type CdsPgxGuidanceInput,
} from '@telesphoros/fhir-utils';
import { fail, loopbackUrl } from './client.js';

export type CdsGuidanceResolver = (parsed: CdsParsedOrderSelect) => Promise<readonly CdsPgxGuidanceInput[]> | readonly CdsPgxGuidanceInput[];

export interface CdsHooksRouterOptions {
  origin: string;
  resolveGuidance: CdsGuidanceResolver;
  now?: () => number;
}

/**
 * Isolated synthetic CDS Hooks 2.0 router (`GET /cds-services` and `POST /cds-services/telesphoros-pgx-order-select`).
 * Loopback-only and refused in production; never imported or mounted by the production Nest API.
 */
export function createCdsHooksRouter({ origin, resolveGuidance, now = Date.now }: CdsHooksRouterOptions) {
  if (process.env.NODE_ENV === 'production') fail('synthetic_only');
  const parsedOrigin = loopbackUrl(origin);
  const smartAppUrl = `${origin}/smart/evidence`;
  const router = express.Router();

  const securityAndHost = (req: Request, res: Response, next: NextFunction) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    });
    if (req.headers.host !== parsedOrigin.host) return res.status(400).json({ error: 'invalid_host' });
    return next();
  };

  router.use('/cds-services', securityAndHost);

  router.get('/cds-services', (_req, res) => {
    return res.status(200).json({ services: [CDS_HOOKS_ORDER_SELECT_SERVICE] });
  });

  router.all('/cds-services', (_req, res) => {
    return res.status(405).json({ error: 'method_not_allowed' });
  });

  router.post('/cds-services/:serviceId', express.json({ limit: '128kb', strict: true }), async (req, res) => {
    if (req.params.serviceId !== CDS_HOOKS_ORDER_SELECT_SERVICE.id) {
      return res.status(404).json({ error: 'unknown_cds_service' });
    }
    const asOfDate = new Date(now()).toISOString().slice(0, 10);
    const parsed = parseCdsHooksOrderSelectRequest(req.body, { asOfDate });
    if (!parsed.ok) {
      return res.status(parsed.reason === 'patient-mismatch' ? 422 : 400).json({
        error: parsed.reason === 'patient-mismatch' ? 'patient_mismatch' : 'invalid_cds_request',
      });
    }
    try {
      const guidance = await resolveGuidance(parsed.value);
      const response = buildCdsHooksOrderSelectResponse(parsed.value, guidance, { smartAppUrl });
      return res.status(200).json(response);
    } catch {
      return res.status(503).json({ error: 'cds_guidance_unavailable' });
    }
  });

  router.all('/cds-services/:serviceId', (_req, res) => {
    return res.status(405).json({ error: 'method_not_allowed' });
  });

  // Translate Express body-parser errors (oversized payload, invalid JSON) without leaking internals.
  router.use('/cds-services', (err: { type?: string; status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (!err) return next();
    if (err.type === 'entity.too.large' || err.status === 413) {
      return res.status(413).json({ error: 'payload_too_large' });
    }
    return res.status(400).json({ error: 'invalid_cds_request' });
  });

  return router;
}
