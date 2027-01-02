import { canonicalHash } from '../services/report-adapter/canonical-json';
import { PROJECTION_VERSION, type RecordTable } from './ledger-types';

/** Anything with a pg-style `query`: a client inside a transaction, or a pool. */
export interface Queryable {
  query<R = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: R[] }>;
}

/**
 * THE projection of each stored record: the one object that is hashed into its ledger event. The writer and the verifier both load
 * rows through `loadProjections`, so they cannot drift apart. A projection contains every column of the row as stored, in a fixed
 * encoding (the specification, section 6.2, lists it):
 *
 *   uuid       lower-case text            timestamptz   `YYYY-MM-DD"T"HH24:MI:SS.US"Z"` in UTC (microseconds; JavaScript dates would lose them)
 *   bigint     decimal STRING              numeric       text exactly as stored ("1.50")
 *   integer    JSON number                 text[]        array of strings, in stored order
 *   jsonb      canonicalized (keys sorted)  free text     NOT included: replaced by {id, bodySha256} of its note
 *
 * Children of an evaluation are ordered deterministically in code (results by `ordinal`, gene states by gene symbol, compared as
 * UTF-16 code units), never by the database's collation.
 */
const UTC = (column: string) => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export type Projection = Record<string, unknown>;

type Row = Record<string, unknown>;

interface Loader {
  sql: string;
  project: (row: Row) => Projection;
}

const note = (id: unknown, digest: unknown) => (id === null || id === undefined ? null : { id, bodySha256: digest });
const common = (r: Row) => ({
  version: PROJECTION_VERSION,
  id: r.id,
  tenantId: r.tenant_id,
  seq: r.seq,
  createdBy: r.created_by,
  createdAt: r.created_at,
  ledgerEventId: r.ledger_event_id,
});

const LOADERS: Record<Exclude<RecordTable, 'evaluations'>, Loader> = {
  report_captures: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 report_id::text AS report_id, pdf_sha256, text_storage_key, text_sha256, text_scalars, poppler_version, runner
            FROM report_captures WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'capture',
      ...common(r),
      reportId: r.report_id,
      pdfSha256: r.pdf_sha256,
      textStorageKey: r.text_storage_key,
      textSha256: r.text_sha256,
      textScalars: r.text_scalars,
      popplerVersion: r.poppler_version,
      runner: r.runner,
    }),
  },
  capture_acceptances: {
    sql: `SELECT a.id::text AS id, a.tenant_id, a.seq::text AS seq, a.created_by, ${UTC('a.created_at')} AS created_at, a.ledger_event_id::text AS ledger_event_id,
                 a.capture_id::text AS capture_id, a.decision, a.text_sha256, a.poppler_version, n.id::text AS note_id, n.body_sha256 AS note_digest
            FROM capture_acceptances a LEFT JOIN event_notes n ON n.id = a.note_id AND n.tenant_id = a.tenant_id WHERE a.id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'capture-decision',
      ...common(r),
      captureId: r.capture_id,
      decision: r.decision,
      textSha256: r.text_sha256,
      popplerVersion: r.poppler_version,
      note: note(r.note_id, r.note_digest),
    }),
  },
  corrections: {
    sql: `SELECT c.id::text AS id, c.tenant_id, c.seq::text AS seq, c.created_by, ${UTC('c.created_at')} AS created_at, c.ledger_event_id::text AS ledger_event_id,
                 c.evaluation_id::text AS evaluation_id, c.report_id::text AS report_id, c.kind, c.reason_code,
                 c.previous_correction_id::text AS previous_correction_id, c.replacement_evaluation_id::text AS replacement_evaluation_id,
                 n.id::text AS note_id, n.body_sha256 AS note_digest
            FROM corrections c LEFT JOIN event_notes n ON n.id = c.note_id AND n.tenant_id = c.tenant_id WHERE c.id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'correction',
      ...common(r),
      evaluationId: r.evaluation_id,
      reportId: r.report_id,
      correctionKind: r.kind,
      reasonCode: r.reason_code,
      previousCorrectionId: r.previous_correction_id,
      replacementEvaluationId: r.replacement_evaluation_id,
      note: note(r.note_id, r.note_digest),
    }),
  },
  cell_disputes: {
    sql: `SELECT d.id::text AS id, d.tenant_id, d.seq::text AS seq, d.created_by, ${UTC('d.created_at')} AS created_at, d.ledger_event_id::text AS ledger_event_id,
                 d.guideline_id, d.guideline_version, d.guideline_content_sha256, d.locator_table, d.locator_row, d.locator_column,
                 n.id::text AS note_id, n.body_sha256 AS note_digest
            FROM cell_disputes d LEFT JOIN event_notes n ON n.id = d.note_id AND n.tenant_id = d.tenant_id WHERE d.id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'dispute',
      ...common(r),
      guidelineId: r.guideline_id,
      guidelineVersion: r.guideline_version,
      guidelineContentSha256: r.guideline_content_sha256,
      locatorTable: r.locator_table,
      locatorRow: r.locator_row,
      locatorColumn: r.locator_column,
      note: note(r.note_id, r.note_digest),
    }),
  },
  cell_dispute_decisions: {
    sql: `SELECT d.id::text AS id, d.tenant_id, d.seq::text AS seq, d.created_by, ${UTC('d.created_at')} AS created_at, d.ledger_event_id::text AS ledger_event_id,
                 d.dispute_id::text AS dispute_id, d.decision, n.id::text AS note_id, n.body_sha256 AS note_digest
            FROM cell_dispute_decisions d LEFT JOIN event_notes n ON n.id = d.evidence_note_id AND n.tenant_id = d.tenant_id WHERE d.id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'dispute-decision',
      ...common(r),
      disputeId: r.dispute_id,
      decision: r.decision,
      evidence: note(r.note_id, r.note_digest),
    }),
  },
  report_patient_decisions: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 report_id::text AS report_id, patient_id::text AS patient_id, report_sha256, object_version, decision, method, basis_code,
                 identifier_id::text AS identifier_id
            FROM report_patient_decisions WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'patient-link-decision',
      ...common(r),
      reportId: r.report_id,
      patientId: r.patient_id,
      reportSha256: r.report_sha256,
      objectVersion: r.object_version,
      decision: r.decision,
      method: r.method,
      basisCode: r.basis_code,
      identifierId: r.identifier_id,
    }),
  },
  patient_merge_proposals: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 kind, source_patient_id::text AS source_patient_id, target_patient_id::text AS target_patient_id, reason_code
            FROM patient_merge_proposals WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'patient-merge-proposal',
      ...common(r),
      mergeKind: r.kind,
      sourcePatientId: r.source_patient_id,
      targetPatientId: r.target_patient_id,
      reasonCode: r.reason_code,
    }),
  },
  patient_merge_decisions: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 proposal_id::text AS proposal_id, decision
            FROM patient_merge_decisions WHERE id = ANY($1::uuid[])`,
    project: (r) => ({ kind: 'patient-merge-decision', ...common(r), proposalId: r.proposal_id, decision: r.decision }),
  },
  // Every column as stored except the retry identity (as capture decisions, 0044); the note is its {id, bodySha256}.
  clinician_result_decisions: {
    sql: `SELECT d.id::text AS id, d.tenant_id, d.seq::text AS seq, d.created_by, ${UTC('d.created_at')} AS created_at, d.ledger_event_id::text AS ledger_event_id,
                 d.result_id::text AS result_id, d.evaluation_id::text AS evaluation_id, d.patient_id::text AS patient_id, d.author_roles,
                 d.membership_version::text AS membership_version, d.entry_kind, d.previous_entry_id::text AS previous_entry_id, d.response, d.detail_codes,
                 to_char(d.review_by, 'YYYY-MM-DD') AS review_by, d.vocabulary_version, ${UTC('d.occurred_at')} AS occurred_at, d.occurred_at_source,
                 d.eligibility_policy, n.id::text AS note_id, n.body_sha256 AS note_digest
            FROM clinician_result_decisions d LEFT JOIN event_notes n ON n.id = d.note_id AND n.tenant_id = d.tenant_id WHERE d.id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'clinician-result-decision',
      ...common(r),
      resultId: r.result_id,
      evaluationId: r.evaluation_id,
      patientId: r.patient_id,
      authorRoles: r.author_roles,
      membershipVersion: r.membership_version,
      entryKind: r.entry_kind,
      previousEntryId: r.previous_entry_id,
      response: r.response,
      detailCodes: r.detail_codes,
      reviewBy: r.review_by,
      vocabularyVersion: r.vocabulary_version,
      occurredAt: r.occurred_at,
      occurredAtSource: r.occurred_at_source,
      eligibilityPolicy: r.eligibility_policy,
      note: note(r.note_id, r.note_digest),
    }),
  },
  // Spec 019 D02a. Every column as stored except the retry identity (as clinician decisions).
  result_acknowledgements: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 result_id::text AS result_id, evaluation_id::text AS evaluation_id, patient_id::text AS patient_id, author_roles,
                 membership_version::text AS membership_version, kind, review_task, basis, basis_rule
            FROM result_acknowledgements WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'result-acknowledgement',
      ...common(r),
      resultId: r.result_id,
      evaluationId: r.evaluation_id,
      patientId: r.patient_id,
      authorRoles: r.author_roles,
      membershipVersion: r.membership_version,
      acknowledgementKind: r.kind,
      reviewTask: r.review_task,
      basis: r.basis,
      basisRule: r.basis_rule,
    }),
  },
  // Spec 020 E1a. Every column as stored: the row has no retry identity and no free text.
  data_provenance: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 subject_kind, capture_id::text AS capture_id, evaluation_id::text AS evaluation_id, origin, interpretation, document_sha256, object_version,
                 ${UTC('received_at')} AS received_at, transform_runner, transform_poppler_version, transform_engine_version, transform_knowledge_set_id,
                 parent_kind, parent_id::text AS parent_id, source_organization, source_type, context, collection_location
            FROM data_provenance WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'data-provenance',
      ...common(r),
      subjectKind: r.subject_kind,
      captureId: r.capture_id,
      evaluationId: r.evaluation_id,
      origin: r.origin,
      interpretation: r.interpretation,
      documentSha256: r.document_sha256,
      objectVersion: r.object_version,
      receivedAt: r.received_at,
      transformRunner: r.transform_runner,
      transformPopplerVersion: r.transform_poppler_version,
      transformEngineVersion: r.transform_engine_version,
      transformKnowledgeSetId: r.transform_knowledge_set_id,
      parentKind: r.parent_kind,
      parentId: r.parent_id,
      sourceOrganization: r.source_organization,
      sourceType: r.source_type,
      context: r.context,
      collectionLocation: r.collection_location,
    }),
  },
  // Spec 020 E1b. Every column as stored; none holds free text (references and codes only, bound to patterns).
  use_grants: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 patient_id::text AS patient_id, purpose, scope, jurisdiction, legal_authority, form_version, terms_version, language,
                 ${UTC('effective_from')} AS effective_from, expiry_kind, ${UTC('expires_at')} AS expires_at, signer, signer_capacity, authority_evidence_ref,
                 recorded_by, witness_or_attester, signed_document_ref, signed_document_sha256, ${UTC('signed_at')} AS signed_at
            FROM use_grants WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'use-grant',
      ...common(r),
      patientId: r.patient_id,
      purpose: r.purpose,
      scope: r.scope,
      jurisdiction: r.jurisdiction,
      legalAuthority: r.legal_authority,
      formVersion: r.form_version,
      termsVersion: r.terms_version,
      language: r.language,
      effectiveFrom: r.effective_from,
      expiryKind: r.expiry_kind,
      expiresAt: r.expires_at,
      signer: r.signer,
      signerCapacity: r.signer_capacity,
      authorityEvidenceRef: r.authority_evidence_ref,
      recordedBy: r.recorded_by,
      witnessOrAttester: r.witness_or_attester,
      signedDocumentRef: r.signed_document_ref,
      signedDocumentSha256: r.signed_document_sha256,
      signedAt: r.signed_at,
    }),
  },
  use_grant_validations: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 grant_id::text AS grant_id, validated_by
            FROM use_grant_validations WHERE id = ANY($1::uuid[])`,
    project: (r) => ({ kind: 'use-grant-validation', ...common(r), grantId: r.grant_id, validatedBy: r.validated_by }),
  },
  use_withdrawals: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 grant_id::text AS grant_id, ${UTC('effective_at')} AS effective_at, recorded_by
            FROM use_withdrawals WHERE id = ANY($1::uuid[])`,
    project: (r) => ({ kind: 'use-withdrawal', ...common(r), grantId: r.grant_id, effectiveAt: r.effective_at, recordedBy: r.recorded_by }),
  },
  use_restrictions: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 patient_id::text AS patient_id, purpose, ${UTC('effective_from')} AS effective_from, ${UTC('effective_until')} AS effective_until, reason_code
            FROM use_restrictions WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'use-restriction',
      ...common(r),
      patientId: r.patient_id,
      purpose: r.purpose,
      effectiveFrom: r.effective_from,
      effectiveUntil: r.effective_until,
      reasonCode: r.reason_code,
    }),
  },
  tenant_use_terms: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 agreement_ref, agreement_version, ${UTC('effective_from')} AS effective_from, ${UTC('effective_until')} AS effective_until,
                 authorized_purposes, authorized_classifications, de_identification_authorized
            FROM tenant_use_terms WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'tenant-use-terms',
      ...common(r),
      agreementRef: r.agreement_ref,
      agreementVersion: r.agreement_version,
      effectiveFrom: r.effective_from,
      effectiveUntil: r.effective_until,
      authorizedPurposes: r.authorized_purposes,
      authorizedClassifications: r.authorized_classifications,
      deIdentificationAuthorized: r.de_identification_authorized,
    }),
  },
  structured_report_revisions: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
      report_id::text AS report_id, patient_id::text AS patient_id, report_sha256, object_version, patient_link_decision_id::text AS patient_link_decision_id,
      parser_version, laboratory_report FROM structured_report_revisions WHERE id=ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'structured-report-revision',
      ...common(r),
      reportId: r.report_id,
      patientId: r.patient_id,
      reportSha256: r.report_sha256,
      objectVersion: r.object_version,
      patientLinkDecisionId: r.patient_link_decision_id,
      parserVersion: r.parser_version,
      laboratoryReport: r.laboratory_report,
    }),
  },
  structured_finding_reviews: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
      request_id::text AS request_id, revision_id::text AS revision_id, report_id::text AS report_id, patient_id::text AS patient_id, report_sha256, object_version,
      patient_link_decision_id::text AS patient_link_decision_id, source_finding_id, decision, reason_code FROM structured_finding_reviews WHERE id=ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'structured-finding-review',
      ...common(r),
      requestId: r.request_id,
      revisionId: r.revision_id,
      reportId: r.report_id,
      patientId: r.patient_id,
      reportSha256: r.report_sha256,
      objectVersion: r.object_version,
      patientLinkDecisionId: r.patient_link_decision_id,
      sourceFindingId: r.source_finding_id,
      decision: r.decision,
      reasonCode: r.reason_code,
    }),
  },
  structured_source_resolutions: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
      request_id::text AS request_id, patient_id::text AS patient_id, laboratory_id, series_id, revision, revision_ids::text[] AS revision_ids, outcome,
      chosen_revision_id::text AS chosen_revision_id, reason_code FROM structured_source_resolutions WHERE id=ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'structured-source-resolution',
      ...common(r),
      requestId: r.request_id,
      patientId: r.patient_id,
      laboratoryId: r.laboratory_id,
      seriesId: r.series_id,
      revision: r.revision,
      revisionIds: r.revision_ids,
      outcome: r.outcome,
      chosenRevisionId: r.chosen_revision_id,
      reasonCode: r.reason_code,
    }),
  },
  patient_followups: {
    sql: `SELECT f.id::text AS id, f.tenant_id, f.seq::text AS seq, f.created_by, ${UTC('f.created_at')} AS created_at, f.ledger_event_id::text AS ledger_event_id,
      f.patient_id::text AS patient_id, f.thread_id::text AS thread_id, f.version, f.medication_id::text AS medication_id, f.decision_id::text AS decision_id,
      f.action, f.assessment, f.due_date::text AS due_date, f.due_timezone, f.assignee, n.id::text AS note_id, n.body_sha256 AS note_digest
      FROM patient_followups f JOIN event_notes n ON n.id=f.note_id AND n.tenant_id=f.tenant_id WHERE f.id=ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'patient-followup',
      ...common(r),
      patientId: r.patient_id,
      threadId: r.thread_id,
      version: r.version,
      medicationId: r.medication_id,
      decisionId: r.decision_id,
      action: r.action,
      assessment: r.assessment,
      dueDate: r.due_date,
      dueTimezone: r.due_timezone,
      assignee: r.assignee,
      note: note(r.note_id, r.note_digest),
    }),
  },
  patient_followup_closure_acks: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
      followup_id::text AS followup_id, thread_id::text AS thread_id, patient_id::text AS patient_id
      FROM patient_followup_closure_acks WHERE id=ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'patient-followup-closure-ack',
      ...common(r),
      followupId: r.followup_id,
      threadId: r.thread_id,
      patientId: r.patient_id,
    }),
  },
  treatment_episodes: {
    sql: `SELECT e.id::text AS id, e.tenant_id, e.seq::text AS seq, e.created_by, ${UTC('e.created_at')} AS created_at, e.ledger_event_id::text AS ledger_event_id,
      e.patient_id::text AS patient_id, e.episode_id::text AS episode_id, e.version, e.medication_id::text AS medication_id,
      e.evaluation_id::text AS evaluation_id, e.decision_id::text AS decision_id, e.status, e.started_on::text AS started_on,
      e.ended_on::text AS ended_on, e.discontinuation_reason, e.dose_value::text AS dose_value, e.dose_unit_ucum, e.route, e.frequency,
      e.indication_system, e.indication_code, e.indication_display, e.pgx_guided, e.source, n.id::text AS note_id, n.body_sha256 AS note_digest
      FROM treatment_episodes e LEFT JOIN event_notes n ON n.id = e.note_id AND n.tenant_id = e.tenant_id WHERE e.id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'treatment-episode',
      ...common(r),
      patientId: r.patient_id,
      episodeId: r.episode_id,
      version: r.version,
      medicationId: r.medication_id,
      evaluationId: r.evaluation_id,
      decisionId: r.decision_id,
      status: r.status,
      startedOn: r.started_on,
      endedOn: r.ended_on,
      discontinuationReason: r.discontinuation_reason,
      doseValue: r.dose_value,
      doseUnitUcum: r.dose_unit_ucum,
      route: r.route,
      frequency: r.frequency,
      indicationSystem: r.indication_system,
      indicationCode: r.indication_code,
      indicationDisplay: r.indication_display,
      pgxGuided: r.pgx_guided,
      source: r.source,
      note: r.note_id ? note(r.note_id, r.note_digest) : null,
    }),
  },
  treatment_observations: {
    sql: `SELECT o.id::text AS id, o.tenant_id, o.seq::text AS seq, o.created_by, ${UTC('o.created_at')} AS created_at, o.ledger_event_id::text AS ledger_event_id,
      o.patient_id::text AS patient_id, o.episode_id::text AS episode_id, o.episode_version_id::text AS episode_version_id,
      o.observation_kind, o.observed_on::text AS observed_on, o.observed_timezone, o.outcome_category,
      o.instrument_code, o.instrument_version, o.coding_system, o.coding_code, o.score_value::text AS score_value,
      o.score_unit_ucum, o.severity_grade, o.adherence, o.source, n.id::text AS note_id, n.body_sha256 AS note_digest
      FROM treatment_observations o LEFT JOIN event_notes n ON n.id = o.note_id AND n.tenant_id = o.tenant_id WHERE o.id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'treatment-observation',
      ...common(r),
      patientId: r.patient_id,
      episodeId: r.episode_id,
      episodeVersionId: r.episode_version_id,
      observationKind: r.observation_kind,
      observedOn: r.observed_on,
      observedTimezone: r.observed_timezone,
      outcomeCategory: r.outcome_category,
      instrumentCode: r.instrument_code,
      instrumentVersion: r.instrument_version,
      codingSystem: r.coding_system,
      codingCode: r.coding_code,
      scoreValue: r.score_value,
      scoreUnitUcum: r.score_unit_ucum,
      severityGrade: r.severity_grade,
      adherence: r.adherence,
      source: r.source,
      note: r.note_id ? note(r.note_id, r.note_digest) : null,
    }),
  },
  // Historical restore rehearsals also run this verifier on pre-0087 schemas.
  // Decode optional columns by name so an older row produces the identical original projection.
  patient_medications: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
      patient_id::text AS patient_id, entry_id::text AS entry_id, version, drug_rxcui, drug_name, list_version, status, start_month, stop_month, source,
      origin.ehr_link_id, encode(origin.ehr_order_digest,'hex') AS ehr_order_digest, origin.ehr_batch_id, ${UTC('origin.ehr_exported_at')} AS ehr_exported_at, origin.ehr_identity_version
      FROM patient_medications m CROSS JOIN LATERAL jsonb_to_record(to_jsonb(m))
        AS origin(ehr_link_id uuid, ehr_order_digest bytea, ehr_batch_id uuid, ehr_exported_at timestamptz, ehr_identity_version integer)
      WHERE m.id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'patient-medication',
      ...common(r),
      patientId: r.patient_id,
      entryId: r.entry_id,
      medicationVersion: r.version,
      rxcui: r.drug_rxcui,
      name: r.drug_name,
      listVersion: r.list_version,
      status: r.status,
      startMonth: r.start_month,
      stopMonth: r.stop_month,
      // Omit the key entirely for existing records to preserve their canonical ledger hashes.
      ...(r.ehr_link_id
        ? { ehr: { linkId: r.ehr_link_id, orderDigest: r.ehr_order_digest, batchId: r.ehr_batch_id, exportedAt: r.ehr_exported_at, identityVersion: r.ehr_identity_version } }
        : {}),
      source: r.source,
    }),
  },
  // Spec 025 PD-a. Every column as stored except the retry identity (as clinician decisions). The three identity fields enter the payload as the sha-256 of
  // nonce || ciphertext: never a plaintext value, and never the ciphertext itself. The coded columns are plaintext by design (D1).
  patient_demographics: {
    sql: `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
                 patient_id::text AS patient_id, version, key_version,
                 encode(sha256(given_name_nonce || given_name_ct), 'hex') AS given_name_sha256,
                 encode(sha256(family_name_nonce || family_name_ct), 'hex') AS family_name_sha256,
                 encode(sha256(date_of_birth_nonce || date_of_birth_ct), 'hex') AS date_of_birth_sha256,
                 sex, birth_year, ethnicity
            FROM patient_demographics WHERE id = ANY($1::uuid[])`,
    project: (r) => ({
      kind: 'patient-demographics',
      ...common(r),
      patientId: r.patient_id,
      version: r.version,
      keyVersion: r.key_version,
      givenNameSha256: r.given_name_sha256,
      familyNameSha256: r.family_name_sha256,
      dateOfBirthSha256: r.date_of_birth_sha256,
      sex: r.sex,
      birthYear: r.birth_year,
      ethnicity: r.ethnicity,
    }),
  },
};

const EVALUATION_SQL = `SELECT id::text AS id, tenant_id, seq::text AS seq, created_by, ${UTC('created_at')} AS created_at, ledger_event_id::text AS ledger_event_id,
       patient_id::text AS patient_id, report_id::text AS report_id, capture_id::text AS capture_id, capture_acceptance_id::text AS capture_acceptance_id,
       disposition, hold_code, binding, knowledge_set_id, engine_version, gene_inputs, occurrences, identity_key,
       source_kind, structured_revision_id::text AS structured_revision_id
  FROM evaluations WHERE id = ANY($1::uuid[])`;
const RESULTS_SQL = `SELECT id::text AS id, evaluation_id::text AS evaluation_id, ordinal, drug, genes, outcome, reason_code, strength, citation, guideline_id,
       guideline_version, recommendation_text, implication, gene_evidence, drug_rxcui, gene_hgnc_ids, pharmvar_versions, cell_origin
  FROM evaluation_results WHERE evaluation_id = ANY($1::uuid[])`;
const GENE_STATES_SQL = `SELECT id::text AS id, evaluation_id::text AS evaluation_id, gene, state, phenotype, diplotype, activity_score::text AS activity_score, reason_code
  FROM evaluation_gene_states WHERE evaluation_id = ANY($1::uuid[])`;

/** UTF-16 code unit order, independent of any database or locale setting. */
const byUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

async function loadEvaluations(db: Queryable, ids: string[]): Promise<Map<string, Projection>> {
  // Sequential on purpose: one client runs one query at a time (concurrent calls are deprecated in node-postgres).
  const headers = await db.query<Row>(EVALUATION_SQL, [ids]);
  const results = await db.query<Row>(RESULTS_SQL, [ids]);
  const states = await db.query<Row>(GENE_STATES_SQL, [ids]);
  const out = new Map<string, Projection>();
  for (const h of headers.rows) {
    const id = h.id as string;
    const ownResults = results.rows.filter((r) => r.evaluation_id === id).sort((a, b) => (a.ordinal as number) - (b.ordinal as number));
    const ownStates = states.rows.filter((r) => r.evaluation_id === id).sort((a, b) => byUnits(a.gene as string, b.gene as string));
    out.set(id, {
      kind: 'evaluation',
      ...common(h),
      patientId: h.patient_id,
      reportId: h.report_id,
      captureId: h.capture_id,
      captureAcceptanceId: h.capture_acceptance_id,
      disposition: h.disposition,
      holdCode: h.hold_code,
      binding: h.binding,
      knowledgeSetId: h.knowledge_set_id,
      engineVersion: h.engine_version,
      geneInputs: h.gene_inputs,
      occurrences: h.occurrences,
      identityKey: h.identity_key,
      // Only a structured evaluation carries its source in the hashed projection: a PDF evaluation's projection, and so its hash, must not change.
      ...(h.source_kind === 'structured-revision' ? { sourceKind: h.source_kind, structuredRevisionId: h.structured_revision_id } : {}),
      results: ownResults.map((r) => ({
        id: r.id,
        ordinal: r.ordinal,
        drug: r.drug,
        genes: r.genes,
        outcome: r.outcome,
        reasonCode: r.reason_code,
        strength: r.strength,
        citation: r.citation,
        guidelineId: r.guideline_id,
        guidelineVersion: r.guideline_version,
        recommendationText: r.recommendation_text,
        implication: r.implication,
        geneEvidence: r.gene_evidence,
        // Spec 033 K2-8: only a result that carries identifiers has them in its hashed projection, so every earlier result hashes as it did.
        ...(r.drug_rxcui === null ? {} : { drugRxcui: r.drug_rxcui, geneHgncIds: r.gene_hgnc_ids, pharmvarVersions: r.pharmvar_versions, cellOrigin: r.cell_origin }),
      })),
      geneStates: ownStates.map((s) => ({
        id: s.id,
        gene: s.gene,
        state: s.state,
        phenotype: s.phenotype,
        diplotype: s.diplotype,
        activityScore: s.activity_score,
        reasonCode: s.reason_code,
      })),
    });
  }
  return out;
}

/** Loads the projection of each id (rows that do not exist are simply absent from the result). */
export async function loadProjections(db: Queryable, table: RecordTable, ids: string[]): Promise<Map<string, Projection>> {
  if (ids.length === 0) return new Map();
  if (table === 'evaluations') return loadEvaluations(db, ids);
  const loader = LOADERS[table];
  const { rows } = await db.query<Row>(loader.sql, [ids]);
  return new Map(rows.map((row) => [row.id as string, loader.project(row)]));
}

/** SHA-256 of the canonical JSON of a projection: the `payload_sha256` of its ledger event. */
export const projectionHash = (projection: Projection): string => canonicalHash(projection);
