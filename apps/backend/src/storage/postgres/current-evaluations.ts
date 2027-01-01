/** SQL that more than one ledger read shares, so that "current" and "the link still applies" mean one thing everywhere. */

/**
 * The newest decision `d` about the report `r` still applies: it names the file (hash and storage version) and the patient the report has now. A decision about an
 * earlier file leaves the report unverified, not quarantined.
 */
export const LINK_APPLIES = `d.report_sha256 = r.sha256 AND d.object_version = r.object_version AND d.patient_id = r.patient_id`;

/**
 * The assessment planner has already checked the immutable lineage. Check what can change after that:
 * a newer laboratory revision, conflicting evidence at any step, or a different resolution of that exact set.
 * As in migration 0069, identical uploads alone do not conflict. A new member of a disputed set voids its choice.
 */
const seriesCurrent = (e: 'e' | 'newest') => `(
  WITH revisions AS (
    SELECT (s.laboratory_report->>'revision')::numeric AS number,
           array_agg(s.id ORDER BY s.id) AS ids,
           count(DISTINCT s.report_sha256) > 1 OR count(DISTINCT s.laboratory_report) > 1 AS conflicted
      FROM structured_report_revisions s
     WHERE s.tenant_id = v.tenant_id AND s.patient_id = v.patient_id
       AND s.laboratory_report->>'laboratoryId' = v.laboratory_report->>'laboratoryId'
       AND s.laboratory_report->>'seriesId' = v.laboratory_report->>'seriesId'
     GROUP BY 1
  )
  SELECT max(g.number) = (v.laboratory_report->>'revision')::numeric
     AND bool_and(NOT g.conflicted OR (
           choice.id IS NOT NULL AND choice.outcome = 'use-revision'
           AND (v.id <> ALL(g.ids) OR choice.chosen_revision_id = v.id)))
     AND COALESCE(jsonb_agg(choice.id ORDER BY choice.id) FILTER (WHERE g.conflicted), '[]'::jsonb)
         = COALESCE(${e}.binding->'sourceResolutionIds', '[]'::jsonb)
    FROM revisions g
    LEFT JOIN LATERAL (
      SELECT x.id, x.outcome, x.chosen_revision_id FROM structured_source_resolutions x
       WHERE g.conflicted AND x.tenant_id = v.tenant_id AND x.patient_id = v.patient_id
         AND x.laboratory_id = v.laboratory_report->>'laboratoryId' AND x.series_id = v.laboratory_report->>'seriesId'
         AND x.revision = g.number AND x.revision_ids = g.ids
       ORDER BY x.seq DESC LIMIT 1
    ) choice ON true)`;

/**
 * An evaluated structured report relies on the exact, sorted review IDs saved in its binding.
 * Select the latest review BEFORE checking acceptance, so even a later re-acceptance needs a new assessment.
 * The revision guard binds reviews to its findings. Require full coverage and fail closed on missing bindings.
 * PDF evaluations and existing holds do not depend on an accepted review set.
 */
export const structuredEvidenceCurrent = (e: 'e' | 'newest') => `(
  ${e}.structured_revision_id IS NULL OR ${e}.disposition = 'held' OR EXISTS (
    SELECT 1 FROM structured_report_revisions v
    WHERE v.tenant_id = ${e}.tenant_id AND v.id = ${e}.structured_revision_id
      AND v.report_id = ${e}.report_id AND v.patient_id = ${e}.patient_id
      AND ${seriesCurrent(e)}
      AND (SELECT bool_and(latest.decision = 'accepted-as-evidence')
                  AND count(*) = jsonb_array_length(v.laboratory_report->'findings')
                  AND jsonb_agg(latest.id ORDER BY latest.id) = ${e}.binding->'reviewIds'
             FROM (SELECT DISTINCT ON (f.source_finding_id) f.id, f.decision
                     FROM structured_finding_reviews f
                    WHERE f.tenant_id = v.tenant_id AND f.revision_id = v.id
                    ORDER BY f.source_finding_id, f.seq DESC) latest)
  ))`;

/**
 * The current evaluation of each report (specification 4.5, amended in section 22): the NEWEST (`seq`) evaluation of the report, if it is
 * ACTIVE and its structured evidence still applies, and otherwise none. An older active evaluation is never promoted when the newest is retracted: a retraction says "do not rely on
 * this", and nobody has said the older one is what to rely on instead. An evaluation is not active when its last correction (the one with
 * no child) is a retraction or a supersession; no corrections, or a last reinstatement, means active.
 * Uses `$1` for the tenant. Computed in one statement, so a list built from it is consistent.
 * With `reportsParam` (the name of a uuid[] parameter, e.g. `$2`) only those reports are looked at: the newest evaluation of a report is the same
 * whichever other reports are read, so the answer for them is unchanged, but the work no longer grows with every report the tenant has.
 */
export const currentEvaluationsSql = (reportsParam?: string) => `
  SELECT newest.id
    FROM (SELECT DISTINCT ON (a.report_id) a.id, a.tenant_id, a.report_id, a.patient_id, a.structured_revision_id, a.disposition, a.binding
            FROM evaluations a
           WHERE a.tenant_id = $1${reportsParam ? ` AND a.report_id = ANY(${reportsParam}::uuid[])` : ''}
           ORDER BY a.report_id, a.seq DESC) newest
   WHERE ${structuredEvidenceCurrent('newest')}
   AND NOT EXISTS (
     -- M2.1c-1: a report whose patient link was rejected for the file it holds now is quarantined, and nothing on it is current.
     SELECT 1 FROM reports r
       JOIN LATERAL (SELECT x.* FROM report_patient_decisions x WHERE x.tenant_id = r.tenant_id AND x.report_id = r.id ORDER BY x.seq DESC LIMIT 1) d ON true
      WHERE r.id = newest.report_id AND r.tenant_id = newest.tenant_id AND d.decision = 'rejected' AND (${LINK_APPLIES}))
   AND NOT EXISTS (
     SELECT 1 FROM corrections c
      WHERE c.tenant_id = newest.tenant_id AND c.evaluation_id = newest.id AND c.kind IN ('retraction', 'supersession')
        AND NOT EXISTS (SELECT 1 FROM corrections n WHERE n.tenant_id = c.tenant_id AND n.previous_correction_id = c.id))`;
export const CURRENT_EVALUATIONS_SQL = currentEvaluationsSql();
