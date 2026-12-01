-- Drops the help lane's caps (0078). The counters are usage, not records: dropping them loses only today's and this month's counts, so this runs whether or not the
-- table holds rows. Like 0029 and 0048, it runs as the NOLOGIN owner telesphoros_jobs: dropping needs ownership, not CREATE on the schema.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL ROLE telesphoros_jobs;
DROP FUNCTION public.help_model_admit(integer, integer);
DROP TABLE public.help_model_usage;
RESET ROLE;
