# Knowledge origins `dpwg` and `fda`, refused in production

Date: 2026-12-17

A knowledge file can now state `dpwg` or `fda` as the origin of a gene map or a guideline cell. The schema version stays 1.4, and no existing file parses or hashes differently.

Production refuses both. The loader now keeps a list of the origins production may load (`cpic`, `pharmgkb`, `pharmvar`) and refuses a file with any other, naming the file and the origin. Approving another origin is a reviewed change to that list, not a setting.

What changed: `packages/cpic-schema/src/knowledge.ts`, `apps/backend/src/services/knowledge/knowledge-loader.ts`, their tests, `docs/cpic-integration.md`, `docs/clinical-validation/knowledge-origins.md` and spec 033 K2-3. Gene modifier lists have their own origin list and loader, and are unchanged.

Not done: the database checks on `evaluation_results.cell_origin` (migration 0071), `knowledge_genes.origin` and `knowledge_recommendation_cells.origin` (0079) still refuse the two new values, so outside production such content loads and can be evaluated, but not stored or projected. A later migration widens them. No file of either origin exists.
