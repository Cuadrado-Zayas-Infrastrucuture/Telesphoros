import type { PoolClient } from 'pg';
import type { LoadedKnowledgeSetIds, UndecidedResult, UndecidedResultsPage } from '../clinician-decisions';
import type { PageRequest } from '../records';
import { CITED_CELL_DISPUTED } from './clinician-decisions';
import { CURRENT_EVALUATIONS_SQL, LINK_APPLIES } from './current-evaluations';

/** How many results a patient's line names. The rest are only counted. */
const RESULTS_NAMED = 3;

/**
 * The results that still need a clinician's decision, by patient (`$1` tenant, `$2` limit, `$3` offset, `$4` and `$5` the loaded lab and synthetic
 * knowledge sets). A result waits when all of these hold:
 *   - its evaluation is the current one of its report (CURRENT_EVALUATIONS_SQL) and was completed, not held;
 *   - the report's patient link is verified for the file and patient the report has now;
 *   - it shows a published recommendation (`shown`), as spec 006 FR-006 asks for a decision;
 *   - no decision stands: a `decision` entry stands unless an `entered-in-error` entry follows it, which is cdrCurrentDecisionId() in shared-types,
 *     because a withdrawal removes exactly the entry it follows and cannot itself be withdrawn;
 *   - the cell it cites is not under dispute. Those are counted apart, so that they do not vanish silently.
 * A merged patient's results are listed under the surviving record. Order is by when the evaluation was stored, then the stored order of its results:
 * never by strength, gene or medicine, which would be a clinical ranking.
 * One statement, so the page and every count come from one snapshot; `totals` always gives a row, so an empty page keeps its counts.
 */
const UNDECIDED_SQL = `
  WITH edges AS MATERIALIZED (SELECT * FROM patient_alias_edges($1)),
  undecided AS MATERIALIZED (
    SELECT res.id, res.evaluation_id, res.drug, res.ordinal, e.seq, p.id AS patient_id, p.label, res.disputed,
           CASE WHEN loaded.id IS NULL THEN 'unknown'
                WHEN COALESCE(e.binding->'overlay'->>'baseKnowledgeSetId', e.knowledge_set_id) = loaded.id THEN 'same'
                ELSE 'changed' END AS knowledge_status
      FROM evaluations e
      CROSS JOIN LATERAL (SELECT CASE WHEN e.structured_revision_id IS NULL THEN $4::text ELSE $5::text END AS id) loaded
      JOIN reports r ON r.id = e.report_id AND r.tenant_id = e.tenant_id
      JOIN LATERAL (SELECT x.* FROM report_patient_decisions x WHERE x.tenant_id = r.tenant_id AND x.report_id = r.id ORDER BY x.seq DESC LIMIT 1) d
        ON d.decision = 'verified' AND (${LINK_APPLIES})
      LEFT JOIN edges m ON m.source_patient_id = e.patient_id
      JOIN patients p ON p.tenant_id = e.tenant_id AND p.id = COALESCE(m.target_patient_id, e.patient_id) AND p.deleted_at IS NULL
      JOIN LATERAL (
        SELECT r.id, r.evaluation_id, r.drug, r.ordinal, ${CITED_CELL_DISPUTED} AS disputed
          FROM evaluation_results r
         WHERE r.tenant_id = e.tenant_id AND r.evaluation_id = e.id AND r.outcome = 'shown'
           AND NOT EXISTS (
             SELECT 1 FROM clinician_result_decisions c
              WHERE c.tenant_id = r.tenant_id AND c.result_id = r.id AND c.entry_kind = 'decision'
                AND NOT EXISTS (SELECT 1 FROM clinician_result_decisions w
                                 WHERE w.tenant_id = c.tenant_id AND w.previous_entry_id = c.id AND w.entry_kind = 'entered-in-error'))) res ON true
     WHERE e.tenant_id = $1 AND e.disposition = 'evaluated' AND e.id IN (${CURRENT_EVALUATIONS_SQL})),
  waiting AS (SELECT * FROM undecided WHERE NOT disputed),
  by_patient AS (SELECT patient_id, label, count(*)::int AS result_count, min(seq) AS first_seq FROM waiting GROUP BY patient_id, label),
  page AS (SELECT * FROM by_patient ORDER BY first_seq LIMIT $2 OFFSET $3),
  totals AS (SELECT (SELECT count(*)::int FROM by_patient) AS total,
                    (SELECT count(*)::int FROM waiting) AS result_total,
                    (SELECT count(*)::int FROM undecided WHERE disputed) AS disputed_total)
  SELECT totals.total, totals.result_total, totals.disputed_total, page.patient_id::text AS patient_id, page.label, page.result_count, named.results
    FROM totals LEFT JOIN page ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('resultId', f.id, 'evaluationId', f.evaluation_id, 'drug', f.drug, 'knowledgeStatus', f.knowledge_status)
                       ORDER BY f.seq, f.ordinal) AS results
        FROM (SELECT * FROM waiting w WHERE w.patient_id = page.patient_id ORDER BY w.seq, w.ordinal LIMIT ${RESULTS_NAMED}) f) named ON true
   ORDER BY page.first_seq`;

interface Row {
  total: number;
  result_total: number;
  disputed_total: number;
  patient_id: string | null;
  label: string | null;
  result_count: number | null;
  results: UndecidedResult[] | null;
}

export async function undecidedResultsPage(client: PoolClient, tenantId: string, loaded: LoadedKnowledgeSetIds, page: PageRequest): Promise<UndecidedResultsPage> {
  const { rows } = await client.query<Row>(UNDECIDED_SQL, [tenantId, page.limit, page.offset, loaded.labKnowledgeSetId, loaded.syntheticKnowledgeSetId]);
  const { total, result_total: resultTotal, disputed_total: disputedTotal } = rows[0]!;
  const items = rows.flatMap((r) => (r.patient_id === null ? [] : [{ patientId: r.patient_id, label: r.label!, resultCount: r.result_count!, results: r.results! }]));
  return { items, total, resultTotal, disputedTotal };
}
