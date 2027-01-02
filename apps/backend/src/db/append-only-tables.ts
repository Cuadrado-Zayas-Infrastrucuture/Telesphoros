/**
 * Every table of the audit design, by what it is allowed to do. A catalog test (test/db/ledger-catalog.pg-spec.ts) reads the live
 * database and fails when a table in the `public` schema is not classified here, or when a classified table lacks what its class requires.
 * Adding a table therefore forces a decision, in code review, about its protection.
 */
export const APPEND_ONLY_CLASSES = {
  /** One row per fact, with its own ledger event (`ledger_event_id`, `created_by`, `seq`). Insert-only for everyone. */
  record: [
    'report_captures',
    'capture_acceptances',
    'evaluations',
    'corrections',
    'cell_disputes',
    'cell_dispute_decisions',
    'report_patient_decisions',
    'patient_merge_proposals',
    'patient_merge_decisions',
    'clinician_result_decisions',
    'result_acknowledgements',
    'data_provenance',
    'use_grants',
    'use_grant_validations',
    'use_withdrawals',
    'use_restrictions',
    'tenant_use_terms',
    'patient_demographics',
    'patient_medications',
    'patient_followups',
    'structured_report_revisions',
    'structured_finding_reviews',
    'structured_source_resolutions',
    'patient_followup_closure_acks',
    'treatment_episodes',
    'treatment_observations',
  ],
  /** Parts of a record, covered by the parent's event. Insert-only; frozen once the parent's event is visible. */
  child: ['evaluation_results', 'evaluation_gene_states'],
  /** The chain itself. Written only by the ledger functions. */
  ledger: ['ledger_events', 'ledger_checkpoints'],
  /** The one controlled-update table: advances by exactly one, together with the event appended in the same transaction. */
  head: ['ledger_heads'],
  /** Free text. Insert-only except the single redaction update. */
  notes: ['event_notes'],
  /** Containment of a damaged ledger (migration 0011): written only by its functions, never updated; open until a clearance names the incident. */
  incident: ['ledger_incidents', 'ledger_incident_clearances'],
  /** Application access evidence: app calls a constrained writer but cannot read or mutate rows. */
  security: ['security_audit_events'],
} as const;

/** Tables from before the ledger: protected by tenant isolation, not by append-only rules. */
export const LEGACY_TABLES = ['patients', 'reports', 'schema_migrations'] as const;

// Local operational state advances under CAS/identity guards; it is not a clinical append-only fact.
export const MUTABLE_OPERATIONAL_TABLES = ['report_upload_runs', 'report_upload_attempts'] as const;

/**
 * Authority state (migration 0017): who belongs to which organization with which roles. Written only by the operator command (the table's
 * owner); the application role can only read its own organization's rows. Rows are never deleted: a removed person's row is the revocation record.
 */
export const AUTHORITY_TABLES = ['tenant_memberships', 'tenants', 'invitations'] as const;

/** Short-lived encrypted browser credentials: tenant-scoped, immutable except terminal revocation; expired rows alone may be removed. */
export const BROWSER_SESSION_TABLES = ['browser_sessions'] as const;

/**
 * A clinic's identifiers for patients (migration 0020): tenant-isolated like the patient rows, holding only keyed digests. The one change a row
 * takes is active to withdrawn, once, with the person who did it; nothing is deleted.
 */
export const PATIENT_IDENTITY_TABLES = ['patient_identifiers'] as const;

/**
 * Possible-duplicate flags (migration 0021): tenant-isolated like the patient rows and truly append-only (no update, delete or truncate for anyone).
 * Not a ledger record: a flag says two patients' identifiers collided, holds no identifier, and decides nothing.
 */
export const PATIENT_DUPLICATE_TABLES = ['patient_duplicate_flags'] as const;

/**
 * The security-event record (migration 0018): append-only, no privilege for the application role (it calls security_event_append()), readable only by the
 * auditor role. Not part of the clinical ledger and not clinical data.
 */
export const SECURITY_AUDIT_TABLES = ['security_events'] as const;

/**
 * The background-job queue (migration 0023), owned by `telesphoros_jobs` and written only by its SECURITY DEFINER functions: the application and the worker can
 * read their organization's `jobs` and `job_attempts` and call functions, nothing more. `job_attempts` is append-only for everyone, the owner included; `jobs`,
 * `job_schedules` and `job_workers` are operational state that advances under the functions' guards (a job's state changes; its history does not).
 */
export const JOB_TABLES = ['jobs', 'job_attempts', 'job_schedules', 'job_workers'] as const;

/**
 * The transactional outbox and the stored-file re-check record (migration 0024), owned by the queue's definer role `telesphoros_jobs`. `outbox_events` is written by
 * the application only through `outbox_append` (inside the business transaction) and changes only by being relayed once; `outbox_routes` is reviewed configuration.
 * `file_verifications` is append-only for everyone, the owner included; the application can read its own organization's rows.
 */
export const OUTBOX_TABLES = ['outbox_events', 'outbox_routes'] as const;
export const VERIFICATION_TABLES = ['file_verifications'] as const;

/**
 * The tenant capability (migration 0028, DATA-01), owned by the NOLOGIN role `telesphoros_capability`. No login holds any privilege on these tables: the session
 * issuer writes only through `tenant_capability_issue`, and a request's binding is read only through `app_tenant()` / `app_actor()`. `capability_issuance_log` is
 * append-only (refuse_mutation); `tenant_capabilities` rows expire and are swept; `capability_purposes` and `tenant_binding_mode` are reviewed configuration.
 * `issuer_request_nonces` (0057) holds replay markers for signed worker requests; each claim forgets those older than 10 minutes.
 */
export const CAPABILITY_TABLES = ['tenant_capabilities', 'capability_issuance_log', 'capability_purposes', 'tenant_binding_mode', 'issuer_request_nonces'] as const;

/**
 * The inactive synthetic agentic fixtures (migration 0029, P2), owned by the NOLOGIN role `telesphoros_jobs`. No login holds a table privilege: the application and the
 * worker call the narrow `agentic_synthetic_*` functions only. Admission, run, reservation and bucket rows advance under those functions' guards; `agentic_synthetic_outcomes`,
 * `agentic_synthetic_audit` and the source rows are immutable. Seeded only by test owners; nothing here is clinical data or a ledger record.
 */
export const AGENTIC_SYNTHETIC_TABLES = [
  'agentic_synthetic_capacity',
  'agentic_synthetic_grants',
  'agentic_synthetic_sources',
  'agentic_synthetic_grant_sources',
  'agentic_synthetic_runs',
  'agentic_synthetic_reservations',
  'agentic_synthetic_buckets',
  'agentic_synthetic_invocations',
  'agentic_synthetic_outcomes',
  'agentic_synthetic_audit',
] as const;

/**
 * The receipts of explanation runs (migration 0048, LLM harness 3b-1), owned by the NOLOGIN role `telesphoros_jobs`. No login holds a table privilege: the application and the
 * worker call `agentic_explain_receipt_append`, `_read` and `_purge` only, each taking its caller from a presented capability. A receipt holds digests, fixed codes and counters
 * and no text (every text column is bound to a pattern); it is never updated, and a delete is refused until the row is 2190 days old.
 * `agentic_explain_runs` (migration 0049) is the durable run: the state advances through `agentic_explain_run_*` only, a finished run is frozen, and a delete is refused until it is 2190 days old.
 */
export const AGENTIC_EXPLAIN_TABLES = ['agentic_explain_receipts', 'agentic_explain_runs'] as const;

/**
 * H1 (0050): immutable operational admission and completion metadata, not clinical ledger facts. Forced tenant RLS; the app admits requests and reads both tables, with no
 * completion writer in H1. H4 (0054) adds the requester's cancellations, written only through their check, which cancels the job that has not started.
 */
export const EVALUATION_REQUEST_TABLES = ['evaluation_requests', 'evaluation_request_completions', 'evaluation_request_cancellations'] as const;

/**
 * Render events (migration 0061, spec 019 D02b): evidence that a result was displayed, never that it was read. Forced tenant RLS and truly append-only
 * (no update, delete or truncate for anyone, the owner included); the application inserts through the BEFORE INSERT check (live clinical-read membership)
 * and reads its own organization's rows. NOT a ledger record (plan P3): no ledger event, no projection, no ledger role reads it.
 */
export const RENDER_EVENT_TABLES = ['result_render_events'] as const;

/**
 * Wrapped patient data keys (migration 0064, spec 025 D2/D8). Tenant-isolated, forced RLS, and the one table here that can lose a row on purpose. It is not a ledger
 * record and not append-only: a ledger record can never be deleted, and erasure (D8) is exactly the deletion of a patient's key, which makes every version of their
 * identity unreadable. The application can read and insert and nothing more (no UPDATE, no DELETE, no TRUNCATE); a row leaves only through
 * `patient_field_key_erase()`, which no login may execute. The worker login holds no privilege on it.
 */
export const FIELD_KEY_TABLES = ['patient_field_keys'] as const;

/**
 * The help lane's caps (migration 0078, spec 053 C3b), owned by the NOLOGIN role `telesphoros_jobs` as the synthetic agentic buckets are. No login holds a table
 * privilege: the application calls `help_model_admit` only, which takes the organization from the transaction's binding. Usage counters that only grow: no
 * question, answer, person or patient, and not a ledger record.
 */
export const HELP_MODEL_TABLES = ['help_model_usage'] as const;

/**
 * Global read-only PostgreSQL Zone K knowledge projection (migration 0079, spec 054). Owned by the migrator;
 * `telesphoros_app` and `telesphoros_worker` hold `SELECT` only (no tenant_id, no clinical patient data, not a ledger record).
 */
export const KNOWLEDGE_PROJECTION_TABLES = [
  'knowledge_sets',
  'knowledge_genes',
  'knowledge_alleles',
  'knowledge_guidelines',
  'knowledge_recommendation_cells',
  'knowledge_modifier_sets',
  'knowledge_gene_modifiers',
] as const;

/**
 * PGx lab orders, assay manifest catalog, and inbound structured ingestion receipts (migration 0080, spec 057).
 * `assay_manifests` is global read-only catalog (`SELECT` for app/worker); `pgx_lab_orders` is tenant-scoped forced-RLS
 * with no-delete/no-truncate triggers; `pgx_ingestion_receipts` is tenant-scoped forced-RLS and append-only (`refuse_mutation`).
 */
export const LAB_ORDER_TABLES = ['assay_manifests', 'pgx_lab_orders', 'pgx_ingestion_receipts'] as const;

/**
 * Recorded medication-list review runs (migration 0082, workflow item #12, issue #246): tenant-scoped, forced RLS, truly
 * append-only (`refuse_mutation`). An organisational record, not a ledger record: no patient, medication or result in it.
 */
export const OPERATIONS_TABLES = ['medication_list_reviews'] as const;

export const ALL_CLASSIFIED_TABLES: readonly string[] = [
  ...Object.values(APPEND_ONLY_CLASSES).flat(),
  ...LEGACY_TABLES,
  ...MUTABLE_OPERATIONAL_TABLES,
  ...AUTHORITY_TABLES,
  ...BROWSER_SESSION_TABLES,
  ...PATIENT_IDENTITY_TABLES,
  ...PATIENT_DUPLICATE_TABLES,
  ...SECURITY_AUDIT_TABLES,
  ...JOB_TABLES,
  ...OUTBOX_TABLES,
  ...VERIFICATION_TABLES,
  ...CAPABILITY_TABLES,
  ...AGENTIC_SYNTHETIC_TABLES,
  ...AGENTIC_EXPLAIN_TABLES,
  ...EVALUATION_REQUEST_TABLES,
  ...RENDER_EVENT_TABLES,
  ...FIELD_KEY_TABLES,
  ...HELP_MODEL_TABLES,
  ...KNOWLEDGE_PROJECTION_TABLES,
  ...LAB_ORDER_TABLES,
  ...OPERATIONS_TABLES,
];
