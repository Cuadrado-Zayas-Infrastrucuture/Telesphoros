# Feature Specification: PGx Ontology Schema 1.4 & Zone K Postgres Projection

**Feature Branch**: `feat/054-pgx-ontology-schema-1-4`

**Created**: 2026-11-30

**Status**: Approved by founder (`ok` on scoped plan, 2026-11-30)

**Input**: Extend Telesphoros's PGx knowledge schema and deterministic engine to support clinical context predicates (indication, population, route), copy-number/structural diplotype activity scoring, non-star-allele inputs (`allele-carrier`, `quantitative-activity`), and a global read-only PostgreSQL Zone K projection, while keeping real `knowledge/cpic/` empty until clinical sign-off and PharmVar licensing clear.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Context-Scoped Guidelines (Clopidogrel, PPIs, TCAs) (Priority: P1)

A pharmacist authors and signs Schema `1.4` guidelines where a single `(drug, genes)` pair has distinct recommendations by clinical context (e.g., cardiovascular ACS/PCI vs. neurovascular stroke for *clopidogrel* + *CYP2C19*, or pediatric vs. adult dosing for *atomoxetine*).

**Why this priority**: Unblocks Clopidogrel (`K2-D4` blocker), SSRIs/TCAs, PPIs, and Voriconazole without risking cross-indication errors.

**Independent Test**: Load two Schema `1.4` guidelines for the same `(drug, genes)` with different `context` predicates; evaluate with matching context (returns `shown`), missing context (fails closed as `held` with `knowledge-gap`), and mismatched context (fails closed as `held`).

**Acceptance Scenarios**:

1. **Given** two reviewed Schema `1.4` guidelines for one `(drug, genes)` with distinct `indication` codes, **When** `evaluate` runs with a matching `context.indicationCode`, **Then** only that guideline cell evaluates and returns `shown`.
2. **Given** the same guidelines, **When** `evaluate` runs without `options.context` or with an unmatched code, **Then** the engine refuses to pick a default and returns `held` (`knowledge-gap`) with no recommendation text.
3. **Given** a knowledge directory that mixes one context-free guideline and one context-scoped guideline for the same `(drug, genes)`, **When** `loadKnowledge` runs, **Then** it fails closed with an explicit loader problem.

---

### User Story 2 - Copy-Number Activity Scoring, Allele-Carrier Status & Enzyme Activity (Priority: P1)

The knowledge schema and deterministic phenotype engine translate *CYP2D6* copy-number diplotypes (e.g., `*1x2/*4`), *HLA-A/B* or *MT-RNR1* carrier findings (`allele-carrier`), and *G6PD* quantitative enzyme activity (`quantitative-activity`) without forcing non-star-allele biology into diploid star-allele tables.

**Why this priority**: Required by candidate modules `C02`–`C05`, `C08`, `C11`–`C12`, `C20`–`C24`, and `C27` in `specs/032-pgx-report-service/coverage.md`.

**Independent Test**: Unit tests in `cpic-schema`, `phenotype-engine.spec.ts`, and `recommendation-engine.spec.ts` verify CNV multiplication, carrier positive/negative lookup, unit-matched enzyme activity ranges, and fail-closed holds on unsupported copy counts or unit mismatches.

**Acceptance Scenarios**:

1. **Given** a Schema `1.4` `activity-score` gene map with `copyNumberSupport: { maxCopies: 6, multiplierMethod: 'linear' }`, **When** `mapPhenotype` receives `*1x2/*4`, **Then** it computes `2 * 1.0 + 0 = 2.0` and resolves the matching range phenotype deterministically.
2. **Given** a Schema `1.4` `allele-carrier` gene map and a `carrier` input (`allele`, `carrierState`), **When** `evaluate` runs, **Then** it resolves the canonical phenotype from the matching `(allele, carrierState)` row or holds as `allele-not-in-definitions` / `no-phenotype-mapping`.
3. **Given** a Schema `1.4` `quantitative-activity` gene map with `unit: "U/g Hb"`, **When** `evaluate` receives an `activity` input with matching unit, **Then** it resolves the range phenotype; on unit mismatch it holds as `no-phenotype-mapping`.

---

### User Story 3 - Global Read-Only PostgreSQL Zone K Projection (Priority: P2)

A signed `KnowledgeSet` (and signed `GeneModifier` lists) can be projected idempotently into global PostgreSQL 16 Zone K tables (`knowledge_sets`, `knowledge_genes`, `knowledge_alleles`, `knowledge_guidelines`, `knowledge_recommendation_cells`, `knowledge_gene_modifiers`), readable by `telesphoros_app` and `telesphoros_worker` and immutable to application writes.

**Why this priority**: Establishes relational Zone K (`pgx-data-model-and-data-products.md`) for fast clinical queries, future FHIR/order integration, and AI context assembly without weakening the signed-JSON source of truth.

**Independent Test**: PostgreSQL 16 integration test (`zone-k-projection.pg-spec.ts`) migrates `0079`, projects a synthetic Schema `1.4` knowledge set as migrator, verifies idempotency, verifies unverified/disputed cell text is stored as `NULL`, and proves `telesphoros_app` can `SELECT` but cannot `INSERT`/`UPDATE`/`DELETE`.

### Edge Cases

- Schema `1.2` and `1.3` knowledge files must parse and hash (`contentSha256`, `fullSha256`, `knowledgeSetId`) **byte-identically** to `main` before this change.
- A Schema `1.3` file attempting to use `1.4`-only fields (`context`, `copyNumberSupport`, `cpicLevel`, `externalRefs`, `allele-carrier`, `quantitative-activity`, `fda`/`dpwg` origin) must be refused by schema validation.
- Duplicate copies beyond `maxCopies` or literal `*1xN` (unknown copy count) must hold as `allele-not-in-definitions` rather than guessing.
- Unverified or disputed cells projected to `knowledge_recommendation_cells` must store `NULL` for `recommendation_text` and `implication` (enforced by a database `CHECK` constraint).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `packages/cpic-schema` MUST support `schemaVersion: "1.4"` alongside `"1.2"` and `"1.3"` without changing any `"1.2"` or `"1.3"` validation rule or canonical JSON hash.
- **FR-002**: Schema `1.4` guidelines MUST support optional `cpicLevel`, `context` (`indication`, `population`, `route`), and `externalRefs` (`fda`, `dpwg`, `cpic`, `pharmgkb`).
- **FR-003**: `knowledge-loader.ts` MUST allow multiple Schema `1.4` guidelines for the same `(drug, genes)` only when every guideline in that group specifies a distinct `context`, and MUST reject mixing context-free and context-scoped guidelines for the same `(drug, genes)`.
- **FR-004**: `recommendation-engine.ts` MUST fail closed (`held` with `knowledge-gap`) when a context-scoped `(drug, genes)` group matches 0 or >1 guidelines for `options.context`.
- **FR-005**: Schema `1.4` gene maps MUST support `copyNumberSupport` on `activity-score` maps, `allele-carrier` maps, and `quantitative-activity` maps (with optional `alleles` for enzyme-activity genes).
- **FR-006**: `phenotype-engine.ts` MUST resolve linear copy-number activity scores, `(allele, carrierState)` lookups, and unit-matched quantitative activity ranges deterministically.
- **FR-007**: Migration `0079_knowledge_zone_k_projection.{up,down}.sql` (`-- compat: expand`) MUST create global Zone K tables without `tenant_id`, grant `SELECT` only to `telesphoros_app` and `telesphoros_worker`, and enforce non-null `recommendation_text` only when `verification_state = 'verified'`.
- **FR-008**: All new tables MUST be classified in `apps/backend/src/db/append-only-tables.ts` and verified by `ledger-catalog.pg-spec.ts` and `schema-acceptance.pg-spec.ts`.

### Key Entities

- **KnowledgeSet / Zone K Tables**: `knowledge_sets`, `knowledge_genes`, `knowledge_alleles`, `knowledge_guidelines`, `knowledge_recommendation_cells`, `knowledge_gene_modifiers` — read-only relational projection keyed by `knowledge_set_id` (64-hex SHA-256).
- **GuidelineContext**: `indication` (`system`, `code`, `label`), `population` (`adult` | `pediatric` | `all`), `route` (string array).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All existing `cpic-schema`, `knowledge-loader`, `phenotype-engine`, `recommendation-engine`, `migration-history`, `tenant-rls-catalog`, `ledger-catalog`, and `schema-acceptance` tests pass without modification to existing `1.2`/`1.3` behavior.
- **SC-002**: Synthetic Schema `1.4` tests prove context branching, fail-closed context holds, `*1x2/*4` CNV scoring, *HLA*-style carrier mapping, and *G6PD*-style enzyme activity mapping.
- **SC-003**: PostgreSQL 16 integration tests prove `0079` applies cleanly, rolls back cleanly, enforces `telesphoros_app` read-only permissions, and projects signed sets idempotently.
