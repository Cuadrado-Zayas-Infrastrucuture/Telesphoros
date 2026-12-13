import { createHash } from 'node:crypto';

/** The tenant appears only as a hash: a stable per-tenant prefix (for storage policies) with no raw identifier or unsafe characters. */
export function tenantPrefix(tenantId: string): string {
  return createHash('sha256').update(tenantId).digest('hex').slice(0, 32);
}

/**
 * Where the text read from a report lives. Content-addressed and deterministic: the same text from the same report always has the
 * same key, so a retry after a failed insert writes identical bytes (an orphan is harmless), and nothing else can legitimately
 * change what is under it. Under `reports/` so the application's storage policy covers it.
 */
export function textObjectKey(tenantId: string, reportId: string, textSha256: string, popplerVersion: string): string {
  return `reports/${tenantPrefix(tenantId)}/${reportId}/text/${textSha256}-${popplerVersion}`;
}

/**
 * Where the canonical ingestion JSON for a lab result lives. Content-addressed and deterministic like `textObjectKey`, but under
 * `canonical/` — never under `intake/` — so the intake inventory invariant (everything under `intake/` is a known attempt) does not
 * apply to it. The file is the exact bytes the lab sent, pinned by the server at ingestion; nothing parses findings out of it here.
 */
export function canonicalIngestionObjectKey(tenantId: string, reportId: string, canonicalSha256: string): string {
  return `reports/${tenantPrefix(tenantId)}/${reportId}/canonical/${canonicalSha256}.json`;
}
