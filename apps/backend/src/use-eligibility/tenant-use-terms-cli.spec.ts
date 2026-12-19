import { PgTenantUseTermsAdmin } from './pg-tenant-use-terms-admin';
import { DATA_CLASSIFICATIONS, TenantUseTermsError, USE_PURPOSES, type RecordTenantUseTermsInput, type TenantUseTermsAdmin, type TenantUseTermsRecord } from './tenant-use-terms';
import { runTenantUseTerms } from './tenant-use-terms-cli';

function makeStubAdmin(overrides: Partial<TenantUseTermsAdmin> = {}): TenantUseTermsAdmin {
  return {
    record: jest.fn(async (input: RecordTenantUseTermsInput): Promise<TenantUseTermsRecord> => ({
      id: '11111111-1111-4111-8111-111111111111',
      ledgerEventId: '22222222-2222-4222-8222-222222222222',
      tenantId: input.tenantId,
      agreementRef: input.agreementRef,
      agreementVersion: input.agreementVersion,
      effectiveFrom: input.effectiveFrom,
      effectiveUntil: input.effectiveUntil ?? null,
      authorizedPurposes: [...input.authorizedPurposes],
      authorizedClassifications: [...input.authorizedClassifications],
      deIdentificationAuthorized: input.deIdentificationAuthorized,
      createdBy: input.by,
      createdAt: '2026-12-07T00:00:00.000Z',
    })),
    list: jest.fn(async (): Promise<TenantUseTermsRecord[]> => []),
    ...overrides,
  };
}

describe('tenant-use-terms operator CLI (Spec 020 E2)', () => {
  it('records valid synthetic tenant use terms and prints a concise summary', async () => {
    const admin = makeStubAdmin();
    const lines: string[] = [];

    const code = await runTenantUseTerms(
      admin,
      [
        'record',
        '--tenant',
        'syn-clinic-01',
        '--agreement-ref',
        'syn-baa-001',
        '--agreement-version',
        'v1.0',
        '--effective-from',
        '2026-01-01T00:00:00Z',
        '--effective-until',
        '2027-01-01T00:00:00Z',
        '--purposes',
        'clinical-care,research',
        '--classifications',
        'coded,de-identified',
        '--de-identification',
        'true',
        '--by',
        'syn-operator-1',
      ],
      (line) => lines.push(line),
    );

    expect(code).toBe(0);
    expect(admin.record).toHaveBeenCalledWith({
      tenantId: 'syn-clinic-01',
      agreementRef: 'syn-baa-001',
      agreementVersion: 'v1.0',
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      effectiveUntil: '2027-01-01T00:00:00.000Z',
      authorizedPurposes: ['clinical-care', 'research'],
      authorizedClassifications: ['coded', 'de-identified'],
      deIdentificationAuthorized: true,
      by: 'syn-operator-1',
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('recorded: id=11111111-1111-4111-8111-111111111111');
    expect(lines[0]).toContain('tenant=syn-clinic-01');
    expect(lines[0]).toContain('ref=syn-baa-001');
    expect(lines[0]).toContain('version=v1.0');
    expect(lines[0]).toContain('de_id=true');
  });

  it('allows omitting --effective-until (open-ended interval)', async () => {
    const admin = makeStubAdmin();
    const lines: string[] = [];

    const code = await runTenantUseTerms(
      admin,
      [
        'record',
        '--tenant',
        'syn-clinic-01',
        '--agreement-ref',
        'syn-baa-002',
        '--agreement-version',
        'v1',
        '--effective-from',
        '2026-01-01T00:00:00Z',
        '--purposes',
        'clinical-care',
        '--classifications',
        'identifiable',
        '--de-identification',
        'false',
        '--by',
        'syn-operator-1',
      ],
      (line) => lines.push(line),
    );

    expect(code).toBe(0);
    expect(admin.record).toHaveBeenCalledWith(
      expect.objectContaining({
        effectiveUntil: null,
        deIdentificationAuthorized: false,
      }),
    );
  });

  it.each([
    ['unknown purpose', '--purposes', 'clinical-care,model-training'],
    ['unknown classification', '--classifications', 'phi'],
    ['invalid boolean', '--de-identification', 'yes'],
    ['agreement-ref with space', '--agreement-ref', 'Synthetic Agreement'],
    ['invalid effective-from', '--effective-from', 'not-a-date'],
  ])('refuses %s with exit code 1 before calling admin.record', async (_label, flag, badValue) => {
    const admin = makeStubAdmin();
    const lines: string[] = [];
    const base: Record<string, string> = {
      '--tenant': 'syn-clinic-01',
      '--agreement-ref': 'syn-baa-001',
      '--agreement-version': 'v1',
      '--effective-from': '2026-01-01T00:00:00Z',
      '--purposes': 'clinical-care',
      '--classifications': 'identifiable',
      '--de-identification': 'false',
      '--by': 'syn-operator-1',
    };
    base[flag] = badValue;
    const args = ['record', ...Object.entries(base).flat()];

    const code = await runTenantUseTerms(admin, args, (line) => lines.push(line));

    expect(code).toBe(1);
    expect(admin.record).not.toHaveBeenCalled();
    expect(lines[0]).toMatch(/^refused:/);
  });

  it('refuses effective-until <= effective-from', async () => {
    const admin = makeStubAdmin();
    const lines2: string[] = [];
    const code2 = await runTenantUseTerms(
      admin,
      [
        'record',
        '--tenant',
        'syn-clinic-01',
        '--agreement-ref',
        'syn-baa-001',
        '--agreement-version',
        'v1',
        '--effective-from',
        '2026-06-01T00:00:00Z',
        '--effective-until',
        '2026-06-01T00:00:00Z',
        '--purposes',
        'clinical-care',
        '--classifications',
        'identifiable',
        '--de-identification',
        'false',
        '--by',
        'syn-operator-1',
      ],
      (line) => lines2.push(line),
    );

    expect(code2).toBe(1);
    expect(admin.record).not.toHaveBeenCalled();
    expect(lines2[0]).toMatch(/effective-until/i);
  });

  it('refuses unknown flags and duplicate flags', async () => {
    const admin = makeStubAdmin();
    const lines: string[] = [];

    const code = await runTenantUseTerms(admin, ['list', '--tenant', 'syn-clinic-01', '--extra', '1'], (line) => lines.push(line));
    expect(code).toBe(1);
    expect(lines[0]).toMatch(/Unknown flag/);

    const lines2: string[] = [];
    const code2 = await runTenantUseTerms(admin, ['list', '--tenant', 'syn-clinic-01', '--tenant', 'syn-clinic-02'], (line) => lines2.push(line));
    expect(code2).toBe(1);
    expect(lines2[0]).toMatch(/Duplicate flag/);
  });

  it('lists recorded tenant use terms', async () => {
    const admin = makeStubAdmin({
      list: jest.fn(async (): Promise<TenantUseTermsRecord[]> => [
        {
          id: '11111111-1111-4111-8111-111111111111',
          ledgerEventId: '22222222-2222-4222-8222-222222222222',
          tenantId: 'syn-clinic-01',
          agreementRef: 'syn-baa-001',
          agreementVersion: 'v1',
          effectiveFrom: '2026-01-01T00:00:00.000Z',
          effectiveUntil: null,
          authorizedPurposes: ['clinical-care'],
          authorizedClassifications: ['identifiable'],
          deIdentificationAuthorized: false,
          createdBy: 'syn-operator-1',
          createdAt: '2026-12-07T00:00:00.000Z',
        },
      ]),
    });
    const lines: string[] = [];

    const code = await runTenantUseTerms(admin, ['list', '--tenant', 'syn-clinic-01'], (line) => lines.push(line));

    expect(code).toBe(0);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('id=11111111-1111-4111-8111-111111111111');
    expect(lines[0]).toContain('ref=syn-baa-001');
    expect(lines[0]).toContain('purposes=clinical-care');
    expect(lines[0]).toContain('until=open');
  });

  it('maps TenantUseTermsError from admin.record to refused + exit code 1', async () => {
    const admin = makeStubAdmin({
      record: jest.fn(async () => {
        throw new TenantUseTermsError('conflict', 'Terms for this agreement reference and version already exist.');
      }),
    });
    const lines: string[] = [];

    const code = await runTenantUseTerms(
      admin,
      [
        'record',
        '--tenant',
        'syn-clinic-01',
        '--agreement-ref',
        'syn-baa-001',
        '--agreement-version',
        'v1',
        '--effective-from',
        '2026-01-01T00:00:00Z',
        '--purposes',
        'clinical-care',
        '--classifications',
        'identifiable',
        '--de-identification',
        'false',
        '--by',
        'syn-operator-1',
      ],
      (line) => lines.push(line),
    );

    expect(code).toBe(1);
    expect(lines[0]).toBe('refused: Terms for this agreement reference and version already exist.');
  });

  it('exposes the Spec 020 E1 vocabulary without unauthorized model-* purposes', () => {
    expect(USE_PURPOSES).toEqual(['clinical-care', 'tenant-quality-improvement', 'research', 'commercial-aggregate', 'payer-program']);
    expect(DATA_CLASSIFICATIONS).toEqual(['identifiable', 'coded', 'limited-data-set', 'de-identified']);
  });
});

describe('PgTenantUseTermsAdmin (unit contract)', () => {
  /** The operator connection makes the capability; the application connection only ever presents it. */
  const fakeOperator = (log: string[] = []) => ({
    query: jest.fn(async (sql: string) => {
      log.push(sql);
      return sql.includes('AS token') ? { rows: [{ token: 'synthetic-capability' }] } : { rows: [] };
    }),
  });

  it('binds tenant and actor inside a transaction, inserts, appends the ledger event, and commits', async () => {
    const calls: Array<{ sql: string; values?: unknown[] }> = [];
    const fakeClient = {
      query: jest.fn(async (sql: string, values?: unknown[]) => {
        calls.push({ sql, values });
        if (sql.includes('INSERT INTO tenant_use_terms')) {
          return { rows: [{ created_at: '2026-12-07T00:00:00.000Z' }] };
        }
        if (sql.includes('FROM tenant_use_terms WHERE id = ANY')) {
          return {
            rows: [
              {
                id: (values?.[0] as string[])[0],
                seq: '1',
                tenant_id: 'syn-clinic-01',
                created_by: 'syn-operator-1',
                created_at: '2026-12-07T00:00:00.000Z',
                ledger_event_id: '22222222-2222-4222-8222-222222222222',
                agreement_ref: 'syn-baa-001',
                agreement_version: 'v1',
                effective_from: '2026-01-01T00:00:00.000Z',
                effective_until: null,
                authorized_purposes: ['clinical-care'],
                authorized_classifications: ['identifiable'],
                de_identification_authorized: false,
              },
            ],
          };
        }
        if (sql.includes('SELECT ledger_append')) {
          return { rows: [{ seq: '1' }] };
        }
        return { rows: [] };
      }),
    };

    const admin = new PgTenantUseTermsAdmin(fakeClient as never, fakeOperator() as never);
    const rec = await admin.record({
      tenantId: 'syn-clinic-01',
      agreementRef: 'syn-baa-001',
      agreementVersion: 'v1',
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      effectiveUntil: null,
      authorizedPurposes: ['clinical-care'],
      authorizedClassifications: ['identifiable'],
      deIdentificationAuthorized: false,
      by: 'syn-operator-1',
    });

    expect(rec.tenantId).toBe('syn-clinic-01');
    expect(rec.agreementRef).toBe('syn-baa-001');
    expect(calls[0]?.sql).toBe('BEGIN');
    for (const setting of ['app.current_tenant_id', 'app.current_actor', 'app.capability']) expect(calls[1]?.sql).toContain(setting);
    expect(calls[1]?.values).toEqual(['syn-clinic-01', 'syn-operator-1', 'synthetic-capability']);
    expect(calls[2]?.sql).toContain('INSERT INTO tenant_use_terms');
    expect(calls.some((c) => c.sql.includes('SELECT ledger_append'))).toBe(true);
    expect(calls[calls.length - 1]?.sql).toBe('COMMIT');
  });

  it('rolls back and maps duplicate (tenant_id, agreement_ref, agreement_version) 23505 to TenantUseTermsError(conflict)', async () => {
    const calls: string[] = [];
    const fakeClient = {
      query: jest.fn(async (sql: string) => {
        calls.push(sql);
        if (sql.includes('INSERT INTO tenant_use_terms')) {
          const err = Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'tenant_use_terms_once_uq' });
          throw err;
        }
        return { rows: [] };
      }),
    };

    const admin = new PgTenantUseTermsAdmin(fakeClient as never, fakeOperator() as never);
    await expect(
      admin.record({
        tenantId: 'syn-clinic-01',
        agreementRef: 'syn-baa-001',
        agreementVersion: 'v1',
        effectiveFrom: '2026-01-01T00:00:00.000Z',
        effectiveUntil: null,
        authorizedPurposes: ['clinical-care'],
        authorizedClassifications: ['identifiable'],
        deIdentificationAuthorized: false,
        by: 'syn-operator-1',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(calls).toContain('ROLLBACK');
  });
});
