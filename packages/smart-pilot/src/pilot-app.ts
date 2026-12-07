import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createCdsHooksRouter, type CdsGuidanceResolver } from './cds-hooks-router.js';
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

export function createPilotApp({
  origin,
  registration,
  dist,
  storedReader,
  cdsResolver,
}: {
  origin: string;
  registration: Registration;
  dist: string;
  storedReader?: StoredPgxReader;
  cdsResolver?: CdsGuidanceResolver;
}) {
  const indexHtml = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const app = express();
  app.disable('x-powered-by');
  if (cdsResolver) {
    app.use(createCdsHooksRouter({ origin, resolveGuidance: cdsResolver }));
  }
  app.use(createPilotRouter({ origin, storedReader, registrations: { openemr: registration } }));
  app.get('/', (_req, res) =>
    res.type('html').send('<h1>Synthetic SMART pilot</h1><p>Read-only. No clinical recommendations. Launch from the isolated OpenEMR patient chart.</p>'),
  );
  app.get('/smart/evidence', (_req, res) => res.type('html').send(indexHtml));
  app.use(express.static(dist, { index: false }));
  return app;
}
