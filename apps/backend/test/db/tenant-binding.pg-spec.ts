import { createHash, randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';
import { registerTenantRow } from '../helpers/membership';

/**
 * DATA-01 slice 3 PR B (specs/001-tenant-capability, migration 0032, tasks T020, T021, T024): the tenant binding policies and the definer functions
 * read the capability through app_tenant() and app_actor(), in mode 'dual' (the setting still works without a capability).
 *
 * Every login is a REAL login (a member of one NOLOGIN group), as in tenant-capability.pg-spec.ts. Data is synthetic: org-alpha has 4 patients,
 * org-beta has 1. Each control that must go red is paired with a positive control in the same run.
 */
jest.setTimeout(60_000);

type Settings = Record<string, string>;
let db: EphemeralDatabase;

const token = () => randomBytes(32).toString('base64url');
const hashOf = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** Runs `work` on its own connection as `url`, in one transaction with these transaction-local settings, then rolls back. */
async function as<T>(url: string, settings: Settings, work: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('BEGIN');
    for (const [key, value] of Object.entries(settings)) await c.query('SELECT set_config($1, $2, true)', [key, value]);
    return await work(c);
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
}
const scalar = async <T>(url: string, settings: Settings, sql: string, params: unknown[] = []): Promise<T> =>
  as(url, settings, async (c) => Object.values((await c.query(sql, params)).rows[0] as object)[0] as T);
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (e: { code?: string }) => e.code,
  );
const owner = <T>(work: (c: Client) => Promise<T>) => withAdmin(db.adminUrl, work);

/** Mints through the issuer login at the current membership version (0031). */
async function issueCurrent(tenant: string, sub: string) {
  const value = token();
  const c = new Client({ connectionString: db.issuerUrl });
  await c.connect();
  try {
    const { rows } = await c.query<{ expires_at: Date | null; refusal: string | null; membership_version: string | null }>(
      'SELECT * FROM tenant_capability_issue_current($1, $2, $3, $4, $5)',
      [tenant, sub, 'request', hashOf(value), 'req-binding-0001'],
    );
    return { token: value, ...rows[0]! };
  } finally {
    await c.end();
  }
}

beforeAll(async () => {
  db = await createEphemeralDatabase({ binding: 'as-migrated' }); // it compares the modes and sets them itself
  await owner(async (c) => {
    for (const tenant of ['org-alpha', 'org-beta']) await registerTenantRow(c, tenant);
    for (const [tenant, sub] of [
      ['org-alpha', 'alice'],
      ['org-beta', 'bob'],
    ]) {
      await c.query(`INSERT INTO tenant_memberships (tenant_id, sub, status, roles, changed_by) VALUES ($1, $2, 'active', ARRAY['clinician'], 'test')`, [tenant, sub]);
    }
    for (const [tenant, n] of [
      ['org-alpha', 4],
      ['org-beta', 1],
    ] as const) {
      for (let i = 0; i < n; i += 1) await c.query(`INSERT INTO patients (tenant_id, created_by, label) VALUES ($1, 'test', $2)`, [tenant, `SYN-${tenant}-${i}`]);
    }
  });
});
afterAll(async () => {
  await db.drop();
});

describe('T020: every tenant-setting policy reads the capability, for every role (0032)', () => {
  it('no policy text reads the setting any more, and exactly 87 read the accessor (47 before H1, its three policies, the H3 completion insert, the two H4 cancellation policies, the two tenant policies of the D01b clinician decisions, the two of the D02a result acknowledgements, the one of the D02b render events, the two of the E1a data provenance, the ten of the E1b use-eligibility records, and the four of spec 025 PD-a: the tenant and ledger policies of the demographics and the two application policies of the wrapped keys; plus the tenant and ledger policies of medications, treatment follow-ups, structured report revisions, finding reviews and source resolutions, and the follow-up closure acknowledgements of spec 047; plus the one of the workflow #12 medication-list reviews)', async () => {
    const rows = await owner((c) =>
      c.query<{ tablename: string; policyname: string; qual: string | null; with_check: string | null }>(
        `SELECT tablename, policyname, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND (qual LIKE '%app.current_tenant_id%' OR with_check LIKE '%app.current_tenant_id%' OR qual LIKE '%app_tenant()%' OR with_check LIKE '%app_tenant()%' OR qual LIKE '%app_tenant_bound()%' OR with_check LIKE '%app_tenant_bound()%')`,
      ),
    ).then((r) => r.rows);
    expect(rows.filter((r) => `${r.qual ?? ''}${r.with_check ?? ''}`.includes('app.current_tenant_id'))).toEqual([]);
    expect(rows).toHaveLength(89);
    expect(rows.every((r) => /\(\s*SELECT\s+(public\.)?app_tenant(_bound)?\(\)/.test(`${r.qual ?? ''}${r.with_check ?? ''}`))).toBe(true);
    // 0047: only the authority tables keep reading the binding of a suspended organization; every other policy reads the active-checked app_tenant().
    const bound = rows.filter((r) => `${r.qual ?? ''}${r.with_check ?? ''}`.includes('app_tenant_bound()'));
    expect([...new Set(bound.map((r) => r.tablename))].sort()).toEqual(['browser_sessions', 'invitations', 'tenant_memberships', 'tenants']);
  });

  it('positive control: the capability alone shows its own organization; a foreign setting beside it reads nothing; the matching setting reads the same', async () => {
    const { token: alpha } = await issueCurrent('org-alpha', 'alice');
    expect(await scalar<number>(db.appUrl, { 'app.capability': alpha }, 'SELECT count(*)::int FROM patients')).toBe(4);
    expect(await scalar<number>(db.appUrl, { 'app.capability': alpha, 'app.current_tenant_id': 'org-alpha' }, 'SELECT count(*)::int FROM patients')).toBe(4);
    expect(await scalar<number>(db.appUrl, { 'app.capability': alpha, 'app.current_tenant_id': 'org-beta' }, 'SELECT count(*)::int FROM patients')).toBe(0);
  });

  it('a forged setting for org-beta plus a write that fires a ledger policy and the ledger function is refused, and writes nothing for beta', async () => {
    const { token: alpha } = await issueCurrent('org-alpha', 'alice');
    const settings = { 'app.capability': alpha, 'app.current_tenant_id': 'org-beta', 'app.current_actor': 'mallory' };
    expect(await code(as(db.appUrl, settings, (c) => c.query(`SELECT ledger_append(gen_random_uuid(), 'note', 'patients', gen_random_uuid(), 'x', 1::smallint)`)))).toBe('42501');
    expect(await owner((c) => c.query(`SELECT count(*)::int AS n FROM ledger_events WHERE tenant_id = 'org-beta'`))).toMatchObject({ rows: [{ n: 0 }] });
  });

  it.each([
    ['two-argument', `SELECT outbox_append('report.file-committed', gen_random_uuid())`],
    ['three-argument (0075)', `SELECT outbox_append('report.file-committed', gen_random_uuid(), 'req-binding-0002')`],
  ])('a forged setting for org-beta beside an org-alpha capability cannot append an outbox event through the %s form', async (_form, sql) => {
    const { token: alpha } = await issueCurrent('org-alpha', 'alice');
    expect(await code(as(db.appUrl, { 'app.capability': alpha, 'app.current_tenant_id': 'org-beta', 'app.current_actor': 'mallory' }, (c) => c.query(sql)))).toBe('42501');
    expect(await code(as(db.appUrl, { 'app.capability': alpha }, (c) => c.query(sql)))).toBe('ok'); // positive control: the capability alone appends
  });

  it('without a capability, dual keeps the setting path (the control: the same forged setting reads beta, which is the fallback slice 6 removes)', async () => {
    expect(await scalar<number>(db.appUrl, { 'app.current_tenant_id': 'org-beta' }, 'SELECT count(*)::int FROM patients')).toBe(1);
  });
});

describe('T021: definer functions bind the actor from the capability, not from the actor setting (0032)', () => {
  it('job_enqueue stores requested_by from the capability even when app.current_actor says mallory (control: without the forged actor, the same person)', async () => {
    const { token: alpha } = await issueCurrent('org-alpha', 'alice');
    // Each as() rolls back, so the row is read back inside the same transaction that wrote it.
    const forged = await as(db.appUrl, { 'app.capability': alpha, 'app.current_tenant_id': 'org-alpha', 'app.current_actor': 'mallory' }, async (c) => {
      const made = (await c.query(`SELECT * FROM job_enqueue('syn-binding-forged', '{}'::jsonb, 'binding-forged-1')`)).rows[0];
      const row = (await c.query<{ requested_by: string }>(`SELECT requested_by FROM jobs WHERE type = 'syn-binding-forged'`)).rows[0];
      return { made, requested_by: row?.requested_by };
    });
    expect(forged).toMatchObject({ made: { created: true }, requested_by: 'alice' });
    const control = await as(db.appUrl, { 'app.capability': alpha, 'app.current_tenant_id': 'org-alpha' }, async (c) => {
      const made = (await c.query(`SELECT * FROM job_enqueue('syn-binding-control', '{}'::jsonb, 'binding-control-1')`)).rows[0];
      const row = (await c.query<{ requested_by: string }>(`SELECT requested_by FROM jobs WHERE type = 'syn-binding-control'`)).rows[0];
      return { made, requested_by: row?.requested_by };
    });
    expect(control).toMatchObject({ made: { created: true }, requested_by: 'alice' });
  });

  /**
   * Every SECURITY DEFINER function the application login can call, and how it knows the organization. These run with their OWNER's rights, past row-level
   * security, so each must take the organization from the capability. A new one fails here until someone has looked at it and named it.
   */
  const APP_DEFINERS: Readonly<Record<string, 'accessor' | 'app_tenant' | 'capability required' | 'claim stored as unverified'>> = {
    app_actor: 'accessor',
    app_capability_version: 'accessor',
    app_tenant: 'accessor',
    app_tenant_bound: 'accessor',
    // agentic_synthetic_identity() and agentic_explain_identity(): they refuse without a capability in EVERY mode.
    agentic_explain_receipt_append: 'capability required',
    agentic_explain_receipt_read: 'capability required',
    agentic_explain_run_admit: 'capability required',
    agentic_explain_run_advance: 'capability required',
    agentic_explain_run_cancel: 'capability required',
    agentic_explain_run_get: 'capability required',
    agentic_synthetic_admit: 'capability required',
    agentic_synthetic_cancel: 'capability required',
    agentic_synthetic_read: 'capability required',
    evaluation_job_cancel: 'app_tenant',
    evaluation_job_fence: 'app_tenant',
    evaluation_request_lock: 'app_tenant',
    help_model_admit: 'app_tenant',
    // Through member_admin_context().
    invitation_cancel: 'app_tenant',
    invitation_create: 'app_tenant',
    invitation_create_keyed: 'app_tenant',
    member_change_roles: 'app_tenant',
    member_remove: 'app_tenant',
    member_sign_out: 'app_tenant',
    job_enqueue: 'app_tenant',
    ledger_append: 'app_tenant',
    membership_assert_current: 'app_tenant',
    outbox_append: 'app_tenant',
    security_audit_record: 'claim stored as unverified',
    security_audit_review: 'app_tenant',
    security_event_append: 'app_tenant',
  };
  const appDefiners = (c: Client) =>
    c
      .query<{ name: string }>(
        `SELECT DISTINCT p.proname AS name FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND has_function_privilege('telesphoros_app', p.oid, 'EXECUTE') ORDER BY 1`,
      )
      .then((r) => r.rows.map((row) => row.name));

  it('names every definer function the application can call, and a new one is found (control)', async () => {
    expect(await owner(appDefiners)).toEqual(Object.keys(APP_DEFINERS).sort());
    const withNew = await owner(async (c) => {
      await c.query('BEGIN');
      try {
        await c.query(`CREATE FUNCTION zz_control_definer() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS 'SELECT 1'`);
        return await appDefiners(c);
      } finally {
        await c.query('ROLLBACK');
      }
    });
    expect(withNew).toContain('zz_control_definer');
  });

  it('patient_identifiers_guard takes the person from the capability: a withdrawal signed by the forged actor is refused, by the real one accepted', async () => {
    const { token: alpha } = await issueCurrent('org-alpha', 'alice');
    const id = await owner(async (c) => {
      const patient = (await c.query<{ id: string }>(`SELECT id FROM patients WHERE tenant_id = 'org-alpha' LIMIT 1`)).rows[0]!.id;
      const made = await c.query<{ id: string }>(
        `INSERT INTO patient_identifiers (id, tenant_id, patient_id, system, value_digest, created_by) VALUES (gen_random_uuid(), 'org-alpha', $1, 'syn-mrn', $2, 'alice') RETURNING id`,
        [patient, hashOf(token())],
      );
      return made.rows[0]!.id;
    });
    const withdraw = (by: string) =>
      code(
        as(db.appUrl, { 'app.capability': alpha, 'app.current_tenant_id': 'org-alpha', 'app.current_actor': 'mallory' }, async (c) => {
          const done = await c.query(`UPDATE patient_identifiers SET status = 'withdrawn', withdrawn_by = $1, withdrawn_at = now() WHERE id = $2`, [by, id]);
          expect(done.rowCount).toBe(1);
        }),
      );
    expect(await withdraw('mallory')).toBe('23000');
    expect(await withdraw('alice')).toBe('ok');
  });

  it('tenant_memberships_audit records the person the capability names, not the one the setting claims', async () => {
    const { token: alpha } = await issueCurrent('org-alpha', 'alice');
    const recorded = await owner(async (c) => {
      await c.query('BEGIN');
      try {
        await c.query(`SELECT set_config('app.capability', $1, true), set_config('app.current_tenant_id', 'org-alpha', true), set_config('app.current_actor', 'mallory', true)`, [
          alpha,
        ]);
        await c.query('SET LOCAL ROLE telesphoros_app');
        await c.query('SELECT member_sign_out()');
        await c.query('RESET ROLE');
        return (await c.query(`SELECT actor_kind, actor_ref, subject_ref FROM security_events WHERE event_type = 'membership.sessions-revoked'`)).rows;
      } finally {
        await c.query('ROLLBACK');
      }
    });
    expect(recorded).toEqual([{ actor_kind: 'person', actor_ref: 'alice', subject_ref: 'alice' }]);
  });

  it('membership_assert_current (FR-007): with a capability it answers for the person and version the capability carries, and for nothing else', async () => {
    const { token: alpha, membership_version: version } = await issueCurrent('org-alpha', 'alice');
    const v = Number(version);
    const ask = (sub: string, ver: number, extra: Settings = {}) =>
      scalar<boolean>(db.appUrl, { 'app.capability': alpha, ...extra }, 'SELECT membership_assert_current($1, $2)', [sub, ver]);
    expect(await ask('alice', v)).toBe(true); // positive control
    expect(await ask('alice', v + 1)).toBe(false);
    expect(await ask('bob', v)).toBe(false);
    expect(await ask('alice', v, { 'app.current_tenant_id': 'org-beta' })).toBe(false); // the mismatch fails closed
  });

  // The check FR-007 adds on top of the membership row: the table alone would accept a stale capability once the version has moved on.
  it('a capability issued before a membership change is refused after it (the version it carries no longer matches), and a fresh one is accepted', async () => {
    const { token: stale, membership_version: before } = await issueCurrent('org-alpha', 'alice');
    await owner((c) => c.query(`UPDATE tenant_memberships SET roles = ARRAY['reviewer'], changed_by = 'test' WHERE tenant_id = 'org-alpha' AND sub = 'alice'`));
    const after = Number(before) + 1;
    expect(await scalar<boolean>(db.appUrl, { 'app.capability': stale }, 'SELECT membership_assert_current($1, $2)', ['alice', after])).toBe(false);
    const { token: fresh } = await issueCurrent('org-alpha', 'alice');
    expect(await scalar<boolean>(db.appUrl, { 'app.capability': fresh }, 'SELECT membership_assert_current($1, $2)', ['alice', after])).toBe(true);
  });

  it('the internal binding is callable by the three class (b) owner roles only, never by an application, worker, verifier, operator, auditor or issuer login', async () => {
    const logins = [db.appUrl, db.workerUrl, db.verifierUrl, db.operatorUrl, db.auditorUrl, db.issuerUrl];
    for (const url of logins) {
      expect(await code(as(url, {}, (c) => c.query(`SELECT tenant_capability_bind_internal('org-alpha', 'x')`)))).toBe('42501');
    }
    const grants = await owner((c) =>
      c.query<{ role: string; ok: boolean }>(
        `SELECT r AS role, has_function_privilege(r, 'public.tenant_capability_bind_internal(text, text)', 'EXECUTE') AS ok FROM unnest(ARRAY['telesphoros_ledger', 'telesphoros_jobs', 'telesphoros_redactor', 'telesphoros_app', 'public']) AS r ORDER BY r`,
      ),
    );
    expect(grants.rows).toEqual([
      { role: 'public', ok: false },
      { role: 'telesphoros_app', ok: false },
      { role: 'telesphoros_jobs', ok: true },
      { role: 'telesphoros_ledger', ok: true },
      { role: 'telesphoros_redactor', ok: true },
    ]);
  });

  it('a class (b) function binds its own tenant and puts app.capability back as it found it, with a forged setting beside it (uploads_sweep as the jobs role)', async () => {
    const result = await owner(async (c) => {
      await c.query('BEGIN');
      try {
        await c.query(`SELECT set_config('app.capability', 'sentinel', true), set_config('app.current_tenant_id', 'org-beta', true)`);
        await c.query('SET LOCAL ROLE telesphoros_jobs');
        const swept = (await c.query(`SELECT * FROM uploads_sweep('org-alpha', 0, true)`)).rows[0];
        await c.query('RESET ROLE');
        const after = (await c.query(`SELECT current_setting('app.capability', true) AS cap`)).rows[0];
        return { swept, after };
      } finally {
        await c.query('ROLLBACK');
      }
    });
    expect(result.swept).toMatchObject({ released: 0 });
    expect(result.after).toEqual({ cap: 'sentinel' });
  });

  it('the internal binding wins over a forged setting only when they agree: its own tenant reads, a foreign setting beside it reads nothing', async () => {
    const reads = (setting: string) =>
      owner(async (c) => {
        await c.query('BEGIN');
        try {
          await c.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [setting]);
          await c.query('SET LOCAL ROLE telesphoros_jobs');
          await c.query(`SELECT tenant_capability_bind_internal('org-alpha', 'uploads-sweep')`);
          return (await c.query(`SELECT public.app_tenant() AS t`)).rows[0];
        } finally {
          await c.query('ROLLBACK');
        }
      });
    expect(await reads('org-alpha')).toEqual({ t: 'org-alpha' });
    expect(await reads('org-beta')).toEqual({ t: null });
  });
});

/**
 * Vacuity guard for T020. A "0 rows under a forged setting" result proves nothing about a table that is empty. This spec seeds three tables
 * (beforeAll). Every other tenant-policy table is listed below as unseeded on purpose: its own domain spec (ledger, uploads, patients,
 * reports, membership, browser sessions) seeds it and asserts its isolation. A table that appears in neither list fails here, so a new
 * policy table cannot pass T020 silently.
 */
describe('T020 vacuity guard: every tenant-policy table is seeded here or listed as unseeded on purpose', () => {
  const SEEDED = ['patients', 'tenant_memberships', 'tenants'];
  const UNSEEDED = [
    'browser_sessions',
    'capture_acceptances',
    'cell_dispute_decisions',
    'cell_disputes',
    // Spec 006 D01b: test/clinician-decisions.e2e-spec.ts seeds it and asserts that another tenant's result is not found.
    'clinician_result_decisions',
    'corrections',
    // Spec 020 E1a: test/db/data-provenance.pg-spec.ts seeds it and asserts that another organization's row is invisible and cannot be written.
    'data_provenance',
    // Spec 020 E1b: test/db/use-eligibility.pg-spec.ts seeds each of the five and asserts that another organization's rows are invisible and cannot be written.
    'tenant_use_terms',
    'use_grant_validations',
    'use_grants',
    'use_restrictions',
    'use_withdrawals',
    // Spec 025 PD-a: test/db/patient-demographics.pg-spec.ts seeds both and asserts that another organization's rows are invisible and cannot be written.
    'patient_demographics',
    'patient_field_keys',
    // Spec 029: patient-medications.pg-spec.ts seeds a record and proves cross-tenant reads and writes are refused.
    'patient_medications',
    'patient_followups',
    // Spec 047: followup-closure-notices.e2e-spec.ts seeds acknowledgements and proves another organization cannot see them.
    'patient_followup_closure_acks',
    // Spec 032: structured-report-records.e2e-spec.ts seeds evidence and verifies API scope and finding-view RLS.
    'structured_report_revisions',
    // Spec 032 S2c: structured-findings-review.e2e-spec.ts seeds decisions through the API and proves the database guards.
    'structured_finding_reviews',
    'structured_source_resolutions',
    'evaluation_gene_states',
    'evaluation_results',
    'evaluations',
    // H1's domain suite seeds both and exercises request/status tenant refusal.
    'evaluation_requests',
    'evaluation_request_completions',
    // H4 (0054): seeded and refused across organizations by evaluation-request-cancel.e2e-spec.
    'evaluation_request_cancellations',
    'event_notes',
    'file_verifications',
    'invitations',
    'job_attempts',
    'jobs',
    'ledger_checkpoints',
    'ledger_events',
    'ledger_heads',
    'patient_duplicate_flags',
    'patient_identifiers',
    'patient_merge_decisions',
    'patient_merge_proposals',
    'report_captures',
    'report_patient_decisions',
    'report_upload_attempts',
    'report_upload_runs',
    'reports',
    // Spec 019 D02a: test/result-acknowledgements.e2e-spec.ts seeds it and asserts that another tenant's result is not found.
    'result_acknowledgements',
    // Spec 019 D02b: test/result-renders.e2e-spec.ts seeds it and asserts that a batch naming another tenant's result is 404 and stores nothing.
    'result_render_events',
    // Spec 057 (0080): PGx lab orders & append-only ingestion receipts enforce forced tenant RLS via app_tenant().
    'pgx_lab_orders',
    'pgx_ingestion_receipts',
    // Workflow #12 (0082): recorded only through the admin operations endpoint; no domain spec seeds it yet.
    'medication_list_reviews',
  ];

  it('the catalog and the two lists agree, and every seeded table holds rows', async () => {
    const tables = (
      await owner((c) =>
        c.query<{ tablename: string }>(
          `SELECT DISTINCT tablename FROM pg_policies WHERE schemaname = 'public' AND (qual LIKE '%app_tenant()%' OR with_check LIKE '%app_tenant()%' OR qual LIKE '%app_tenant_bound()%' OR with_check LIKE '%app_tenant_bound()%') ORDER BY tablename`,
        ),
      )
    ).rows.map((r) => r.tablename);
    const listed = [...SEEDED, ...UNSEEDED];
    expect(tables.filter((t) => !listed.includes(t))).toEqual([]); // a new table must be listed here
    expect(listed.filter((t) => !tables.includes(t))).toEqual([]); // a listed table must still exist as a policy table
    for (const t of SEEDED) {
      const { rows } = await owner((c) => c.query<{ n: number }>(`SELECT count(*)::int AS n FROM public."${t}"`));
      expect([t, rows[0]!.n > 0]).toEqual([t, true]);
    }
  });
});

/**
 * Catalog checks that close T-extra 4 (every role that can touch a tenant-policy table can run the accessors its policy calls), the caller
 * list of T025 (the internal binding is called only by the four named functions), and T023 (the policy's capability read is an InitPlan, once
 * per statement, not once per row).
 */
describe('0032 catalog checks: grants, callers and the plan shape', () => {
  it('every telesphoros role that a policy calling app_tenant() applies to can execute app_tenant() and app_actor() (the verifier has an open policy and needs neither)', async () => {
    const roles = (
      await owner((c) =>
        c.query<{ grantee: string }>(
          `SELECT DISTINCT r AS grantee FROM pg_policies p, unnest(p.roles) AS r
        WHERE p.schemaname = 'public' AND (p.qual LIKE '%app_tenant()%' OR p.with_check LIKE '%app_tenant()%') AND r LIKE 'telesphoros_%'
        ORDER BY 1`,
        ),
      )
    ).rows.map((r) => r.grantee);
    expect(roles.length).toBeGreaterThan(0); // a control: the query finds the roles that touch the policy tables
    const checks = await owner((c) =>
      c.query<{ role: string; tenant: boolean; actor: boolean }>(
        `SELECT r AS role, has_function_privilege(r, 'public.app_tenant()', 'EXECUTE') AS tenant,
              has_function_privilege(r, 'public.app_actor()', 'EXECUTE') AS actor
         FROM unnest($1::text[]) AS r ORDER BY r`,
        [roles],
      ),
    );
    expect(checks.rows.filter((r) => !r.tenant || !r.actor)).toEqual([]);
  });

  it('the internal binding is called by exactly the four named class (b) functions, and by no other definition in public', async () => {
    const callers = (
      await owner((c) =>
        c.query<{ proname: string }>(
          `SELECT DISTINCT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc LIKE '%tenant_capability_bind_internal(%' ORDER BY 1`,
        ),
      )
    ).rows.map((r) => r.proname);
    expect(callers).toEqual(['job_held', 'ledger_record_checkpoint', 'redact_event_note', 'uploads_sweep']);
  });

  it('the policy reads the capability once per statement: the plan for patients has an InitPlan for app_tenant(), with the capability presented', async () => {
    const { token: alpha } = await issueCurrent('org-alpha', 'alice');
    const plan = await as(db.appUrl, { 'app.capability': alpha }, async (c) =>
      (await c.query<{ 'QUERY PLAN': string }>('EXPLAIN SELECT * FROM patients')).rows.map((r) => r['QUERY PLAN']).join('\n'),
    );
    expect(plan).toMatch(/InitPlan/);
  });
});
