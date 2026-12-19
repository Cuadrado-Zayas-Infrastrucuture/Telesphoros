-- compat: breaking
-- Reverts 0084: the two bodies of 0024 and 0035, verbatim. They work only in the binding modes 'guc' and 'dual', so 0085 is reverted first.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_other text;
BEGIN
  SELECT string_agg(e.signature, ', ') INTO v_other
    FROM (VALUES ('public.file_verification_target(uuid,text)', '0267532319a58f5e2cde582a6f9075c5'),
            ('public.file_verification_stale(uuid,text,integer,integer)', 'a855a0064e7d5c7032eb04a2d61a6661')) AS e(signature, body)
   WHERE (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure(e.signature)) IS DISTINCT FROM e.body;
  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'Reverting 0084 expects its own bodies and found another in: %. Nothing was changed.', v_other;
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
DECLARE h record;
BEGIN
  SELECT * INTO h FROM public.job_held(p_job, p_worker, ARRAY['files.verify-stored']);
  RETURN QUERY SELECT r.id, r.storage_key, r.object_version, r.sha256, r.size_bytes, r.content_type FROM public.reports r
    WHERE r.tenant_id = h.tenant_id AND r.id = (h.payload ->> 'reportId')::uuid AND r.uploaded_at IS NOT NULL AND r.deleted_at IS NULL AND r.object_version IS NOT NULL;
END
$$;

CREATE OR REPLACE FUNCTION public.file_verification_stale(p_job uuid, p_worker text, p_limit integer, p_max_age_seconds integer)
RETURNS TABLE (report_id uuid, storage_key text, object_version text, sha256 text, size_bytes bigint, content_type text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS
$$
#variable_conflict use_column
DECLARE h record;
BEGIN
  IF p_limit < 1 OR p_limit > 200 OR p_max_age_seconds < 60 THEN RAISE EXCEPTION 'Limits out of range.' USING ERRCODE = 'invalid_parameter_value'; END IF;
  SELECT * INTO h FROM public.job_held(p_job, p_worker, ARRAY['files.verify-stale']);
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
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM telesphoros_jobs;
