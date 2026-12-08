import express, { type NextFunction, type Request, type Response } from 'express';
import {
  buildCdsHooksOrderSelectResponse,
  buildCdsHooksOrderSignResponse,
  buildCdsHooksPatientViewResponse,
  CDS_HOOKS_ORDER_SELECT_SERVICE,
  CDS_HOOKS_ORDER_SIGN_SERVICE,
  CDS_HOOKS_PATIENT_VIEW_SERVICE,
  parseCdsHooksOrderSelectRequest,
  parseCdsHooksOrderSignRequest,
  parseCdsHooksPatientViewRequest,
  type CdsGeneModifierInput,
  type CdsParsedOrderSelect,
  type CdsParsedPatientView,
  type CdsPgxGuidanceInput,
  type CdsPreTestLcdRule,
} from '@telesphoros/fhir-utils';
import { fail, loopbackUrl } from './client.js';

export type CdsGuidanceResolverResult =
  readonly CdsPgxGuidanceInput[] | { readonly guidance: readonly CdsPgxGuidanceInput[]; readonly geneModifiers?: readonly CdsGeneModifierInput[] };

export type CdsGuidanceResolver = (parsed: CdsParsedOrderSelect) => Promise<CdsGuidanceResolverResult> | CdsGuidanceResolverResult;

export interface CdsPatientViewResolverResult {
  readonly lcdRules: readonly CdsPreTestLcdRule[];
  readonly existingTestedGenes?: readonly string[];
}

export type CdsPatientViewResolver = (parsed: CdsParsedPatientView) => Promise<CdsPatientViewResolverResult> | CdsPatientViewResolverResult;

export interface CdsHooksRouterOptions {
  origin: string;
  resolveGuidance: CdsGuidanceResolver;
  resolvePatientView?: CdsPatientViewResolver;
  now?: () => number;
}

/**
 * Isolated synthetic CDS Hooks 2.0 router (`GET /cds-services`, `POST /cds-services/telesphoros-pgx-order-select`,
 * `POST /cds-services/telesphoros-pgx-order-sign`, and opt-in `POST /cds-services/telesphoros-pgx-patient-view`).
 * `POST /cds-services/telesphoros-pgx-order-sign`, and optional `POST /cds-services/telesphoros-pgx-patient-view`).
 * Loopback-only and refused in production; never imported or mounted by the production Nest API.
 */
export function createCdsHooksRouter({ origin, resolveGuidance, resolvePatientView, now = Date.now }: CdsHooksRouterOptions) {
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
    const services = resolvePatientView
      ? [CDS_HOOKS_ORDER_SELECT_SERVICE, CDS_HOOKS_ORDER_SIGN_SERVICE, CDS_HOOKS_PATIENT_VIEW_SERVICE]
      : [CDS_HOOKS_ORDER_SELECT_SERVICE, CDS_HOOKS_ORDER_SIGN_SERVICE];
    return res.status(200).json({ services });
  });

  router.all('/cds-services', (_req, res) => {
    return res.status(405).json({ error: 'method_not_allowed' });
  });

  router.post('/cds-services/:serviceId', express.json({ limit: '128kb', strict: true }), async (req, res) => {
    const isOrderSelect = req.params.serviceId === CDS_HOOKS_ORDER_SELECT_SERVICE.id;
    const isOrderSign = req.params.serviceId === CDS_HOOKS_ORDER_SIGN_SERVICE.id;
    const isPatientView = req.params.serviceId === CDS_HOOKS_PATIENT_VIEW_SERVICE.id && resolvePatientView !== undefined;
    if (!isOrderSelect && !isOrderSign && !isPatientView) {
      return res.status(404).json({ error: 'unknown_cds_service' });
    }

    if (isPatientView) {
      const parsed = parseCdsHooksPatientViewRequest(req.body);
      if (!parsed.ok) {
        return res.status(parsed.reason === 'patient-mismatch' ? 422 : 400).json({
          error: parsed.reason === 'patient-mismatch' ? 'patient_mismatch' : 'invalid_cds_request',
        });
      }
      try {
        const { lcdRules, existingTestedGenes } = await resolvePatientView(parsed.value);
        const response = buildCdsHooksPatientViewResponse(parsed.value, lcdRules, {
          smartAppUrl,
          ...(existingTestedGenes ? { existingTestedGenes } : {}),
    const isPatientView = Boolean(resolvePatientView) && req.params.serviceId === CDS_HOOKS_PATIENT_VIEW_SERVICE.id;
    if (!isOrderSelect && !isOrderSign && !isPatientView) {
      return res.status(404).json({ error: 'unknown_cds_service' });
    }
    if (isPatientView && resolvePatientView) {
      const parsedPv = parseCdsHooksPatientViewRequest(req.body);
      if (!parsedPv.ok) {
        return res.status(parsedPv.reason === 'patient-mismatch' ? 422 : 400).json({
          error: parsedPv.reason === 'patient-mismatch' ? 'patient_mismatch' : 'invalid_cds_request',
        });
      }
      try {
        const resolved = await resolvePatientView(parsedPv.value);
        const response = buildCdsHooksPatientViewResponse(parsedPv.value, resolved.lcdRules, {
          existingTestedGenes: resolved.existingTestedGenes,
          smartAppUrl,
        });
        return res.status(200).json(response);
      } catch {
        return res.status(503).json({ error: 'cds_guidance_unavailable' });
      }
    }

    const asOfDate = new Date(now()).toISOString().slice(0, 10);
    const parsed = isOrderSelect ? parseCdsHooksOrderSelectRequest(req.body, { asOfDate }) : parseCdsHooksOrderSignRequest(req.body, { asOfDate });
    if (!parsed.ok) {
      return res.status(parsed.reason === 'patient-mismatch' ? 422 : 400).json({
        error: parsed.reason === 'patient-mismatch' ? 'patient_mismatch' : 'invalid_cds_request',
      });
    }
    try {
      const resolved = await resolveGuidance(parsed.value);
      const isBundle = !Array.isArray(resolved) && 'guidance' in resolved;
      const guidance = isBundle ? resolved.guidance : resolved;
      const geneModifiers = isBundle ? resolved.geneModifiers : undefined;
      const build = isOrderSelect ? buildCdsHooksOrderSelectResponse : buildCdsHooksOrderSignResponse;
      const response = build(parsed.value, guidance, { smartAppUrl, ...(geneModifiers ? { geneModifiers } : {}) });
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
