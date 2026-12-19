-- compat: breaking
-- DATA-01 slice 5 (specs/001-tenant-capability): the worker's stored-file checks keep working when the database requires a capability (0085).
--
-- job_held (0024, 0032) proves the caller holds a running job, binds the job's organization for its own reads, and gives app.capability back before it returns.
-- The two functions below then read `reports` AFTER that, so only the setting job_held leaves behind was binding them. In
-- 'capability' mode the setting binds nothing: the target came back empty, which the worker reads as "the report is gone" and ends the job as a success. The
-- stored-file re-check would have stopped, quietly, for every organization.
-- Now each binds the organization of the job it was shown to hold, for its own statements, and puts app.capability back (FR-015), as uploads_sweep does.
-- file_verification_record and job_lab_orders_tat_sweep need nothing (their tables have a policy for the jobs role), nor does job_uploads_sweep (uploads_sweep
-- binds itself).
--
-- Same signatures, owner and grants. Labelled breaking because functions are redefined; an older image calls them unchanged.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';

-- Precondition: the bodies being replaced are the ones 0024 and 0035 left.
DO $pre$
DECLARE v_other text;
BEGIN
  SELECT string_agg(e.signature, ', ') INTO v_other
    FROM (VALUES ('public.file_verification_target(uuid,text)', 'b0ca6f0349c3b34bdadc2b0f0bf62ada'),
            ('public.file_verification_stale(uuid,text,integer,integer)', '5fd21c78e53cf859943ef90a4d15e834')) AS e(signature, body)
   WHERE (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure(e.signature)) IS DISTINCT FROM e.body;
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'Migration 0084 expects the 0024 and 0035 bodies and found another in: %. Nothing was changed.', v_other;
  END IF;
END
$pre$;

GRANT CREATE ON SCHEMA public TO telesphoros_jobs; -- only while this migration runs (revoked at its end)
SET LOCAL ROLE telesphoros_jobs;

CREATE OR REPLACE FUNCTION public.file_verification_target(p_job uuid, p_worker text)
RETURNS TABLE (report_id uuid, storage_key text, object_version text, sha256 text, size_bytes bigint, content_type text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS
$$
#variable_conflict use_column
DECLARE
  h record;
  v_prev text := nullif(current_setting('app.capability', true), '');
BEGIN
  SELECT * INTO h FROM public.job_held(p_job, p_worker, ARRAY['files.verify-stored']);
  PERFORM public.tenant_capability_bind_internal(h.tenant_id, p_worker);
  RETURN QUERY SELECT r.id, r.storage_key, r.object_version, r.sha256, r.size_bytes, r.content_type FROM public.reports r
    WHERE r.tenant_id = h.tenant_id AND r.id = (h.payload ->> 'reportId')::uuid AND r.uploaded_at IS NOT NULL AND r.deleted_at IS NULL AND r.object_version IS NOT NULL;
  PERFORM set_config('app.capability', coalesce(v_prev, ''), true);
END
$$;

CREATE OR REPLACE FUNCTION public.file_verification_stale(p_job uuid, p_worker text, p_limit integer, p_max_age_seconds integer)
RETURNS TABLE (report_id uuid, storage_key text, object_version text, sha256 text, size_bytes bigint, content_type text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS
$$
#variable_conflict use_column
DECLARE
  h record;
  v_prev text := nullif(current_setting('app.capability', true), '');
BEGIN
  IF p_limit < 1 OR p_limit > 200 OR p_max_age_seconds < 60 THEN RAISE EXCEPTION 'Limits out of range.' USING ERRCODE = 'invalid_parameter_value'; END IF;
  SELECT * INTO h FROM public.job_held(p_job, p_worker, ARRAY['files.verify-stale']);
  PERFORM public.tenant_capability_bind_internal(h.tenant_id, p_worker);
  RETURN QUERY
    SELECT r.id, r.storage_key, r.object_version, r.sha256, r.size_bytes, r.content_type
      FROM public.reports r
      LEFT JOIN LATERAL (
        SELECT max(v.verified_at) FILTER (WHERE v.outcome <> 'unreadable') AS checked_at,
               max(v.verified_at) AS attempted_at
          FROM public.file_verifications v WHERE v.tenant_id = r.tenant_id AND v.report_id = r.id
      ) lv ON true
     WHERE r.tenant_id = h.tenant_id AND r.uploaded_at IS NOT NULL AND r.deleted_at IS NULL AND r.object_version IS NOT NULL
       AND (lv.checked_at IS NULL OR lv.checked_at < now() - make_interval(secs => p_max_age_seconds))
     ORDER BY lv.attempted_at NULLS FIRST, r.seq
     LIMIT p_limit;
  PERFORM set_config('app.capability', coalesce(v_prev, ''), true);
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM telesphoros_jobs;
