import { zoneKGroundingChunkSchema, type ZoneKGroundingChunk } from './schema';

export interface ZoneKGroundingQuery {
  gene?: string;
  drug?: string;
  rxcui?: string;
  textQuery?: string;
  limit?: number;
}

export interface ZoneKGroundingHit {
  chunk: ZoneKGroundingChunk;
  score: number;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9*./-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/**
 * Pure, deterministic, zero-PHI retrieval over in-memory Zone K guideline,
 * FDA modifier table, and AssayManifest limitation chunks.
 *
 * Returns exact citable chunks sorted deterministically by relevance score and
 * chunkId (no embeddings or external vector store required).
 */
export function queryZoneKGrounding(rawChunks: readonly ZoneKGroundingChunk[], query: ZoneKGroundingQuery): ZoneKGroundingHit[] {
  const chunks = rawChunks.map((c) => zoneKGroundingChunkSchema.parse(c));
  const limit = Math.min(Math.max(query.limit ?? 5, 1), 20);
  const queryTokens = query.textQuery ? Array.from(new Set(tokenize(query.textQuery))) : [];

  const hits: ZoneKGroundingHit[] = [];

  for (const chunk of chunks) {
    if (query.gene && chunk.gene && chunk.gene.toUpperCase() !== query.gene.toUpperCase()) continue;
    if (query.gene && !chunk.gene) continue;
    if (query.drug && chunk.drug && chunk.drug.toLowerCase() !== query.drug.toLowerCase()) continue;
    if (query.rxcui && chunk.rxcui && chunk.rxcui.toLowerCase() !== query.rxcui.toLowerCase()) continue;

    let score = 0;
    if (query.gene && chunk.gene?.toUpperCase() === query.gene.toUpperCase()) score += 4;
    if (query.drug && chunk.drug?.toLowerCase() === query.drug.toLowerCase()) score += 4;
    if (query.rxcui && chunk.rxcui?.toLowerCase() === query.rxcui.toLowerCase()) score += 5;

    if (queryTokens.length > 0) {
      const haystack = `${chunk.title} ${chunk.text} ${chunk.citationLocator}`.toLowerCase();
      for (const token of queryTokens) {
        if (haystack.includes(token)) score += 1;
      }
    } else if (score === 0 && !query.gene && !query.drug && !query.rxcui) {
      score = 1;
    }

    if (score > 0) {
      hits.push({ chunk, score });
    }
  }

  return hits.sort((a, b) => b.score - a.score || a.chunk.chunkId.localeCompare(b.chunk.chunkId)).slice(0, limit);
}
