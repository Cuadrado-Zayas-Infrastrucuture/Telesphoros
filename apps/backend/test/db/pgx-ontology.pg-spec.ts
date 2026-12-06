import { resolve } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Client } from 'pg';
import request from 'supertest';
import { pgClientConfig } from '../../src/db/tls';
import { PgxOntologyService } from '../../src/pgx-ontology/pgx-ontology.service';
import { runKnowledgeProject } from '../../src/services/knowledge/knowledge-project-cli';
import { createTestApp, usingPostgres } from '../helpers/app';
import { createEphemeralDatabase, type EphemeralDatabase } from '../helpers/database';
import { bearer, signToken } from '../helpers/tokens';

const REPO_ROOT = resolve(__dirname, '..', '..', '..', '..');
const ONTOLOGY_PACK_DIR = resolve(REPO_ROOT, 'data/fixtures/knowledge/synthetic-pgx-ontology');
const MODIFIERS_DIR = resolve(REPO_ROOT, 'data/fixtures/knowledge/synthetic-modifiers');

(usingPostgres() ? describe : describe.skip)('PGx ontology Zone K PostgreSQL projection and read-only retrieval', () => {
  let db: EphemeralDatabase;
  let app: NestExpressApplication;

  beforeAll(async () => {
    db = await createEphemeralDatabase();
    app = await createTestApp({ postgresUrl: db.appUrl, ownerUrl: db.adminUrl });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  it('projects synthetic-pgx-ontology + modifiers via knowledge-project CLI runner and serves from Zone K as telesphoros_app', async () => {
    const adminClient = new Client(pgClientConfig(db.adminUrl));
    await adminClient.connect();
    const lines: string[] = [];
    try {
      const code = await runKnowledgeProject(adminClient, ['--dir', ONTOLOGY_PACK_DIR, '--modifiers-dir', MODIFIERS_DIR], {}, (line) => lines.push(line));
      expect(code).toBe(0);
      expect(lines.some((l) => l.startsWith('knowledge_set: ') && l.includes('genes=9') && l.includes('guidelines=10'))).toBe(true);
      expect(lines.some((l) => l.startsWith('gene_modifier_set: '))).toBe(true);

      const rawUnverified = await adminClient.query<{ recommendation_text: string | null; implication: string | null }>(
        `SELECT recommendation_text, implication
           FROM knowledge_recommendation_cells
          WHERE guideline_id = 'omeprazole-cyp2c19'
            AND verification_state = 'unverified'`,
      );
      expect(rawUnverified.rows).toHaveLength(1);
      expect(rawUnverified.rows[0]?.recommendation_text).toBeNull();
      expect(rawUnverified.rows[0]?.implication).toBeNull();
    } finally {
      await adminClient.end();
    }

    // Least-privilege runtime role (`db.appUrl`) reads global Zone K tables via `Database.withCatalog`.
    const service = app.get(PgxOntologyService);
    const overview = await service.getOverview();
    expect(overview.source).toBe('zone-k-postgres');
    expect(overview.counts.loadedGenes).toBe(9);
    expect(overview.counts.guidelines).toBe(10);
    expect(overview.counts.heldCells).toBe(1);
    expect(overview.counts.modifiers).toBeGreaterThan(0);

    const cyp2d6 = overview.genes.find((g) => g.symbol === 'CYP2D6');
    expect(cyp2d6?.copyNumberSupport).toEqual({
      maxCopies: 4,
      multiplierMethod: 'linear',
      copyableAlleles: ['*1', '*2', '*10', '*41'],
    });
    expect(overview.genes.find((g) => g.symbol === 'HLA-B')?.methodType).toBe('allele-carrier');
    expect(overview.genes.find((g) => g.symbol === 'G6PD')?.methodType).toBe('quantitative-activity');

    const token = await signToken({ sub: 'zk-reader', roles: ['reader'], tenant: 'tenant-zone-k' });
    const pciRes = await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup?drug=clopidogrel&indicationCode=415070008').set(bearer(token)).expect(200);
    expect(pciRes.body.source).toBe('zone-k-postgres');
    expect(pciRes.body.guidelines.map((g: { id: string }) => g.id)).toEqual(['clopidogrel-cyp2c19-pci']);

    const omeprazoleRes = await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup?drug=omeprazole').set(bearer(token)).expect(200);
    const serialized = JSON.stringify(omeprazoleRes.body);
    expect(serialized).not.toContain('SYNTHETIC_UNVERIFIED_SECRET_WORDING_DO_NOT_EXPOSE');
    expect(serialized).not.toContain('SYNTHETIC_UNVERIFIED_IMPLICATION_DO_NOT_EXPOSE');
  });
});
