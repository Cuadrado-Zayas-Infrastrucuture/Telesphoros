import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { CdsPreTestLcdRule } from '@telesphoros/fhir-utils';
import { createCdsHooksRouter, type CdsGuidanceResolver, type CdsPatientViewResolver } from './cds-hooks-router.js';
import { createStoredCdsGuidanceResolver } from './cds-stored-resolver.js';
import { createPilotRouter } from './router.js';
import type { StoredPgxReader } from './stored-pgx.js';
import type { Registration } from './types.js';

export function loadOptionalCdsResolver(root: string): CdsGuidanceResolver | undefined {
  const cdsPath = path.join(root, 'openemr/.runtime/cds-resolver.json');
  if (!fs.existsSync(cdsPath)) return undefined;
  if ((fs.statSync(cdsPath).mode & 0o077) !== 0) throw new Error('CDS resolver credentials require private file permissions');
  return createStoredCdsGuidanceResolver(JSON.parse(fs.readFileSync(cdsPath, 'utf8')));
}

export function loadOptionalPatientViewResolver(root: string): CdsPatientViewResolver | undefined {
  const pvPath = path.join(root, 'openemr/.runtime/cds-patient-view.json');
  if (!fs.existsSync(pvPath)) return undefined;
  if ((fs.statSync(pvPath).mode & 0o077) !== 0) throw new Error('CDS patient-view config requires private file permissions');
  const raw = JSON.parse(fs.readFileSync(pvPath, 'utf8')) as {
    mode?: unknown;
    lcdRules?: unknown;
    testedGenesByPatient?: unknown;
  };
  if (raw.mode !== 'synthetic-lcd-gatekeeper' || !Array.isArray(raw.lcdRules)) {
    throw new Error('Invalid synthetic CDS patient-view configuration');
  }
  const lcdRules = raw.lcdRules as readonly CdsPreTestLcdRule[];
  const testedMap =
    raw.testedGenesByPatient && typeof raw.testedGenesByPatient === 'object' && !Array.isArray(raw.testedGenesByPatient)
      ? (raw.testedGenesByPatient as Readonly<Record<string, readonly string[]>>)
      : {};
  return (parsed) => ({
    lcdRules,
    existingTestedGenes: testedMap[parsed.patientId] ?? [],
  });
}

export function createPilotApp({
  origin,
  registration,
  dist,
  storedReader,
  cdsResolver,
  patientViewResolver,
}: {
  origin: string;
  registration: Registration;
  dist: string;
  storedReader?: StoredPgxReader;
  cdsResolver?: CdsGuidanceResolver;
  patientViewResolver?: CdsPatientViewResolver;
}) {
  const indexHtml = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const app = express();
  app.disable('x-powered-by');
  if (cdsResolver) {
    app.use(
      createCdsHooksRouter({
        origin,
        resolveGuidance: cdsResolver,
        ...(patientViewResolver ? { resolvePatientView: patientViewResolver } : {}),
      }),
    );
  }
  app.use(createPilotRouter({ origin, storedReader, registrations: { openemr: registration } }));
  app.get('/', (_req, res) =>
    res.type('html').send('<h1>Synthetic SMART pilot</h1><p>Read-only. No clinical recommendations. Launch from the isolated OpenEMR patient chart.</p>'),
  );
  app.get('/smart/evidence', (_req, res) => res.type('html').send(indexHtml));
  app.use(express.static(dist, { index: false }));
  return app;
}
