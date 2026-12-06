import { resolve } from 'node:path';
import { runKnowledgeProject } from './knowledge-project-cli';
import type { ZoneKSqlClient } from './zone-k-projector';

const REPO_ROOT = resolve(__dirname, '..', '..', '..', '..', '..');
const ONTOLOGY_PACK_DIR = resolve(REPO_ROOT, 'data/fixtures/knowledge/synthetic-pgx-ontology');

function noopClient(): ZoneKSqlClient {
  return {
    query: async () => ({ rows: [] }),
  };
}

describe('runKnowledgeProject CLI handler', () => {
  it('returns exit code 2 and usage when --dir is missing or unknown flags are passed', async () => {
    const out1: string[] = [];
    expect(await runKnowledgeProject(noopClient(), [], {}, (l) => out1.push(l))).toBe(2);
    expect(out1.join('\n')).toContain('knowledge-project --dir');

    const out2: string[] = [];
    expect(await runKnowledgeProject(noopClient(), ['--dir', ONTOLOGY_PACK_DIR, '--bogus'], {}, (l) => out2.push(l))).toBe(2);
  });

  it('refuses synthetic pack when --production is requested', async () => {
    await expect(runKnowledgeProject(noopClient(), ['--dir', ONTOLOGY_PACK_DIR, '--production'], {}, () => undefined)).rejects.toThrow(
      /synthetic test content is not allowed in production/,
    );
  });

  it('projects non-production synthetic ontology pack and prints counts', async () => {
    const queries: string[] = [];
    const client: ZoneKSqlClient = {
      query: async (sql: string) => {
        queries.push(sql);
        return { rows: [] };
      },
    };
    const out: string[] = [];
    const code = await runKnowledgeProject(client, ['--dir', ONTOLOGY_PACK_DIR], {}, (l) => out.push(l));
    expect(code).toBe(0);
    expect(out[0]).toMatch(/^knowledge_set: [0-9a-f]{64} \(mode=non-production, genes=9, guidelines=10\)$/);
    expect(queries.some((q) => q.includes('INSERT INTO knowledge_sets'))).toBe(true);
    expect(queries.some((q) => q.includes('INSERT INTO knowledge_recommendation_cells'))).toBe(true);
  });
});
