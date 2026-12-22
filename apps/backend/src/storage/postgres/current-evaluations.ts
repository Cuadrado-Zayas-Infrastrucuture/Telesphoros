/** SQL that more than one ledger read shares, so that "current" and "the link still applies" mean one thing everywhere. */

/**
 * The newest decision `d` about the report `r` still applies: it names the file (hash and storage version) and the patient the report has now. A decision about an
 * earlier file leaves the report unverified, not quarantined.
 */
export const LINK_APPLIES = `d.report_sha256 = r.sha256 AND d.object_version = r.object_version AND d.patient_id = r.patient_id`;

/**
 * The current evaluation of each report (specification 4.5, amended in section 22): the NEWEST (`seq`) evaluation of the report, if it is
 * ACTIVE, and otherwise none. An older active evaluation is never promoted when the newest is retracted: a retraction says "do not rely on
 * this", and nobody has said the older one is what to rely on instead. An evaluation is not active when its last correction (the one with
 * no child) is a retraction or a supersession; no corrections, or a last reinstatement, means active.
 * Uses `$1` for the tenant. Computed in one statement, so a list built from it is consistent.
 * With `reportsParam` (the name of a uuid[] parameter, e.g. `$2`) only those reports are looked at: the newest evaluation of a report is the same
 * whichever other reports are read, so the answer for them is unchanged, but the work no longer grows with every report the tenant has.
 */
export const currentEvaluationsSql = (reportsParam?: string) => `
  SELECT newest.id
    FROM (SELECT DISTINCT ON (a.report_id) a.id, a.tenant_id, a.report_id
            FROM evaluations a
           WHERE a.tenant_id = $1${reportsParam ? ` AND a.report_id = ANY(${reportsParam}::uuid[])` : ''}
           ORDER BY a.report_id, a.seq DESC) newest
   WHERE NOT EXISTS (
     -- M2.1c-1: a report whose patient link was rejected for the file it holds now is quarantined, and nothing on it is current.
     SELECT 1 FROM reports r
       JOIN LATERAL (SELECT x.* FROM report_patient_decisions x WHERE x.tenant_id = r.tenant_id AND x.report_id = r.id ORDER BY x.seq DESC LIMIT 1) d ON true
      WHERE r.id = newest.report_id AND r.tenant_id = newest.tenant_id AND d.decision = 'rejected' AND (${LINK_APPLIES}))
   AND NOT EXISTS (
     SELECT 1 FROM corrections c
      WHERE c.tenant_id = newest.tenant_id AND c.evaluation_id = newest.id AND c.kind IN ('retraction', 'supersession')
        AND NOT EXISTS (SELECT 1 FROM corrections n WHERE n.tenant_id = c.tenant_id AND n.previous_correction_id = c.id))`;
export const CURRENT_EVALUATIONS_SQL = currentEvaluationsSql();
