import { loadEnv } from './env';

const base = { NODE_ENV: 'development', JWT_SECRET: 'a-test-secret-that-is-comfortably-over-32-chars' };
const SYNTHETIC_PROFILE = JSON.stringify({
  version: 'evaluation-execution-profile/1',
  codeArtifactSha256: 'a'.repeat(64),
  executionManifestSha256: 'b'.repeat(64),
  knowledgeSetId: 'c'.repeat(64),
  recordingsSha256: 'd'.repeat(64),
});

describe('loadEnv', () => {
  it('applies safe defaults', () => {
    expect(loadEnv({ ...base })).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      LOG_LEVEL: 'info',
      AUTH_VERIFIER: 'hmac',
    });
  });

  it('defaults medication writes to disabled and accepts only an explicit enabled/disabled choice', () => {
    expect(loadEnv(base)).toMatchObject({ MEDICATION_WRITES: 'disabled' });
    expect(loadEnv({ ...base, MEDICATION_WRITES: 'enabled' })).toMatchObject({ MEDICATION_WRITES: 'enabled' });
    expect(loadEnv({ ...base, MEDICATION_WRITES: 'disabled' })).toMatchObject({ MEDICATION_WRITES: 'disabled' });
    for (const value of ['true', 'false', 'on', '']) expect(() => loadEnv({ ...base, MEDICATION_WRITES: value })).toThrow(/MEDICATION_WRITES/);
  });

  it('coerces PORT from a string and rejects out-of-range ports', () => {
    expect(loadEnv({ ...base, PORT: '8080' }).PORT).toBe(8080);
    expect(() => loadEnv({ ...base, PORT: '70000' })).toThrow(/PORT/);
    expect(() => loadEnv({ ...base, PORT: 'abc' })).toThrow(/PORT/);
  });

  it('sizes the application database pool from DATABASE_POOL_MAX: 10 by default, bounded, named when refused', () => {
    expect(loadEnv({ ...base }).DATABASE_POOL_MAX).toBe(10);
    expect(loadEnv({ ...base, DATABASE_POOL_MAX: '4' }).DATABASE_POOL_MAX).toBe(4);
    for (const bad of ['0', '51', '2.5', 'ten']) expect(() => loadEnv({ ...base, DATABASE_POOL_MAX: bad })).toThrow(/DATABASE_POOL_MAX/);
  });

  it('refuses to start without NODE_ENV, and names it: a missing setting must not mean development (audit 2026-10-27, A1)', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: undefined })).toThrow(/NODE_ENV/);
    expect(loadEnv(base).NODE_ENV).toBe('development'); // control: stated explicitly, it loads
  });

  it('refuses to start without a secret, and names the variable', () => {
    expect(() => loadEnv({ NODE_ENV: 'development' })).toThrow(/JWT_SECRET/);
  });

  it('rejects a short secret WITHOUT echoing it back', () => {
    const shortSecret = 'hunter2-too-short';
    let message = '';
    try {
      loadEnv({ JWT_SECRET: shortSecret });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/JWT_SECRET/);
    expect(message).not.toContain(shortSecret);
  });

  it('rejects an unknown log level or verifier', () => {
    expect(() => loadEnv({ ...base, LOG_LEVEL: 'verbose' })).toThrow(/LOG_LEVEL/);
    expect(() => loadEnv({ ...base, AUTH_VERIFIER: 'none' })).toThrow(/AUTH_VERIFIER/);
  });

  describe('authentication settings', () => {
    const cognito = {
      NODE_ENV: 'development',
      AUTH_VERIFIER: 'cognito',
      COGNITO_REGION: 'us-east-2',
      COGNITO_USER_POOL_ID: 'us-east-2_AbCdEf123',
      COGNITO_APP_CLIENT_ID: 'client123',
    };

    it('hmac needs a secret; cognito needs a client id plus region and pool', () => {
      expect(() => loadEnv({ NODE_ENV: 'development', AUTH_VERIFIER: 'hmac' })).toThrow(/JWT_SECRET/);
      expect(loadEnv(cognito).AUTH_VERIFIER).toBe('cognito');
      expect(() => loadEnv({ ...cognito, COGNITO_APP_CLIENT_ID: undefined })).toThrow(/COGNITO_APP_CLIENT_ID/);
      expect(() => loadEnv({ ...cognito, COGNITO_REGION: undefined })).toThrow(/COGNITO_REGION/);
      expect(() => loadEnv({ ...cognito, COGNITO_USER_POOL_ID: 'not-a-pool' })).toThrow(/COGNITO_USER_POOL_ID/);
    });

    it('accepts a development issuer override instead of region and pool', () => {
      expect(loadEnv({ NODE_ENV: 'development', AUTH_VERIFIER: 'cognito', COGNITO_APP_CLIENT_ID: 'c', COGNITO_ISSUER: 'http://127.0.0.1:4010' }).COGNITO_ISSUER).toBe(
        'http://127.0.0.1:4010',
      );
    });
  });

  describe('CORS origins', () => {
    it('defaults to none and parses a comma-separated list', () => {
      expect(loadEnv({ ...base }).CORS_ALLOWED_ORIGINS).toEqual([]);
      expect(loadEnv({ ...base, CORS_ALLOWED_ORIGINS: 'https://a.example.com, http://localhost:5173' }).CORS_ALLOWED_ORIGINS).toEqual([
        'https://a.example.com',
        'http://localhost:5173',
      ]);
    });
    it('rejects anything that is not a bare origin (paths, wildcards, trailing slashes)', () => {
      for (const bad of ['https://a.example.com/', 'https://a.example.com/app', '*', 'a.example.com']) {
        expect(() => loadEnv({ ...base, CORS_ALLOWED_ORIGINS: bad })).toThrow(/CORS_ALLOWED_ORIGINS/);
      }
    });
  });

  it('takes the listener certificate and key together, or neither', () => {
    expect(loadEnv({ ...base, TLS_CERT_PEM: 'cert', TLS_KEY_PEM: 'key' })).toMatchObject({ TLS_CERT_PEM: 'cert', TLS_KEY_PEM: 'key' });
    expect(loadEnv({ ...base }).TLS_CERT_PEM).toBeUndefined();
    expect(() => loadEnv({ ...base, TLS_CERT_PEM: 'cert' })).toThrow(/TLS_KEY_PEM/);
    expect(() => loadEnv({ ...base, TLS_KEY_PEM: 'key' })).toThrow(/TLS_KEY_PEM/);
  });

  describe('production fails closed', () => {
    const production = {
      NODE_ENV: 'production',
      AUTH_VERIFIER: 'cognito',
      COGNITO_REGION: 'us-east-2',
      COGNITO_USER_POOL_ID: 'us-east-2_AbCdEf123',
      COGNITO_APP_CLIENT_ID: 'client123',
      STORAGE_DRIVER: 'postgres',
      DATABASE_URL: 'postgres://app@db/app',
      DATABASE_SSL: 'require',
      OBJECT_STORAGE_DRIVER: 's3',
      REPORTS_BUCKET: 'a-bucket',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com',
      LEDGER_VERIFIER_DATABASE_URL: 'postgres://verifier@db/app',
      TRUST_PROXY_HOPS: '1',
      INVITATION_DIGEST_KEY: 'ab'.repeat(32),
      IDENTIFIER_DIGEST_KEY: 'cd'.repeat(32),
      PATIENT_FIELD_KMS_KEY_ID: 'alias/synthetic-patient-fields',
      TLS_CERT_PEM: 'synthetic-cert-pem',
      TLS_KEY_PEM: 'synthetic-key-pem',
    };

    it('starts with the real setup', () => {
      expect(loadEnv(production).NODE_ENV).toBe('production');
    });

    describe("Help's model switch (spec 053 C3b, C4b)", () => {
      const on = {
        ...production,
        HELP_MODEL: 'enabled',
        HELP_MODEL_ID: 'anthropic.claude-haiku-4-5-20251001-v1:0',
        HELP_MODEL_REGION: 'us-east-2',
        HELP_MODEL_TENANT_DAILY_CAP: '50',
        HELP_MODEL_FLEET_MONTHLY_CAP: '1000',
      };
      const profile = 'us.anthropic.claude-haiku-4-5-20251001-v1:0';
      const entry = {
        profileId: profile,
        destinationRegions: ['us-east-1', 'us-east-2'],
        organizationPolicy: { 'us-east-1': 'allowed', 'us-east-2': 'allowed' },
        baaAndResidencyCover: true,
        recordedOn: '2026-12-01',
      };

      it('is off by default with caps of 0, and accepts caps alone', () => {
        expect(loadEnv(production)).toMatchObject({ HELP_MODEL: 'disabled', HELP_MODEL_TENANT_DAILY_CAP: 0, HELP_MODEL_FLEET_MONTHLY_CAP: 0 });
        expect(loadEnv({ ...production, HELP_MODEL_TENANT_DAILY_CAP: '25', HELP_MODEL_FLEET_MONTHLY_CAP: '5000' })).toMatchObject({ HELP_MODEL_TENANT_DAILY_CAP: 25 });
        expect(() => loadEnv({ ...production, HELP_MODEL_TENANT_DAILY_CAP: '-1' })).toThrow(/HELP_MODEL_TENANT_DAILY_CAP/);
      });

      it('turns on with a pinned model in us-east-2 and caps above 0, or an allow-listed profile (control for each refusal below)', () => {
        expect(loadEnv(on)).toMatchObject({ HELP_MODEL: 'enabled', HELP_MODEL_ID: on.HELP_MODEL_ID, HELP_MODEL_REGION: 'us-east-2' });
        expect(loadEnv({ ...on, HELP_MODEL_ID: profile, HELP_MODEL_PROFILE_ALLOWLIST: JSON.stringify(entry) })).toMatchObject({ HELP_MODEL_ID: profile });
      });

      it.each([
        ['no model id', { HELP_MODEL_ID: undefined }, /HELP_MODEL_ID.*required/],
        ['no region', { HELP_MODEL_REGION: undefined }, /HELP_MODEL_REGION.*required/],
        ['another region', { HELP_MODEL_REGION: 'us-east-1' }, /HELP_MODEL_ID.*REGION/],
        ['a model id that is not pinned', { HELP_MODEL_ID: 'claude-haiku' }, /HELP_MODEL_ID.*MODEL_ID/],
        ['a global profile', { HELP_MODEL_ID: 'global.anthropic.claude-haiku-4-5-20251001-v1:0' }, /HELP_MODEL_ID.*GLOBAL_PROFILE/],
        ['a geographic profile without the founder’s entry', { HELP_MODEL_ID: profile }, /HELP_MODEL_ID.*PROFILE_NOT_ALLOWED/],
        ['an entry that is not JSON', { HELP_MODEL_ID: profile, HELP_MODEL_PROFILE_ALLOWLIST: '{not json' }, /HELP_MODEL_PROFILE_ALLOWLIST/],
        ['a tenant cap of 0', { HELP_MODEL_TENANT_DAILY_CAP: '0' }, /HELP_MODEL.*above 0/],
        ['a fleet cap of 0', { HELP_MODEL_FLEET_MONTHLY_CAP: '0' }, /HELP_MODEL.*above 0/],
      ])('refuses being on with %s', (_name, over, message) => {
        expect(() => loadEnv({ ...on, ...over })).toThrow(message);
      });

      it.each(['HELP_MODEL_ID', 'HELP_MODEL_REGION', 'HELP_MODEL_PROFILE_ALLOWLIST'])('refuses %s while the switch is off', (name) => {
        expect(() => loadEnv({ ...production, [name]: 'x' })).toThrow(new RegExp(`${name}.*only be set when HELP_MODEL=enabled`));
      });
    });

    describe('the synthetic structured assessment switch (spec 032 S3)', () => {
      const switched = { ...production, SYNTHETIC_ASSESSMENT: 'enabled', SYNTHETIC_KNOWLEDGE_DIR: '/synthetic', BUILD_VERSION: 'sha256-abcdef012345' };

      it('is off by default, and production accepts it only with everything its records need (control for each refusal below)', () => {
        expect(loadEnv(production).SYNTHETIC_ASSESSMENT).toBe('disabled');
        expect(loadEnv(switched)).toMatchObject({ NODE_ENV: 'production', SYNTHETIC_ASSESSMENT: 'enabled', LAB_REPORT_PIPELINE: 'disabled' });
      });

      it.each([
        ['an in-memory store', { STORAGE_DRIVER: 'memory' }, /STORAGE_DRIVER/],
        ['in-memory file storage', { OBJECT_STORAGE_DRIVER: 'memory' }, /OBJECT_STORAGE_DRIVER/],
        ['no ledger verifier login', { LEDGER_VERIFIER_DATABASE_URL: undefined }, /LEDGER_VERIFIER_DATABASE_URL/],
        ['no synthetic knowledge directory', { SYNTHETIC_KNOWLEDGE_DIR: undefined }, /SYNTHETIC_KNOWLEDGE_DIR.*required/],
        ['no build version', { BUILD_VERSION: undefined }, /BUILD_VERSION/],
        ['a disposable local run', { LOCAL_STORAGE_RUN_ID: '11111111-1111-4111-8111-111111111111' }, /SYNTHETIC_ASSESSMENT.*local/],
      ])('refuses %s', (_name, over, message) => {
        expect(() => loadEnv({ ...switched, ...over })).toThrow(message);
      });

      it('is not the pipeline: it refuses to be enabled beside it, and the pipeline is still refused in production', () => {
        expect(() => loadEnv({ ...switched, LAB_REPORT_PIPELINE: 'enabled', LAB_REPORT_FIXTURES_DIR: '/f', KNOWLEDGE_DIR: '/k' })).toThrow(/LAB_REPORT_PIPELINE/);
        const development = { ...switched, NODE_ENV: 'development', LAB_REPORT_PIPELINE: 'enabled', LAB_REPORT_FIXTURES_DIR: '/f', KNOWLEDGE_DIR: '/k' };
        expect(() => loadEnv({ ...development, AUTH_VERIFIER: 'hmac', JWT_SECRET: 'x'.repeat(40) })).toThrow(/SYNTHETIC_ASSESSMENT.*two different integrations/);
      });

      it('states its own requirements outside production too, where the production list does not already imply them (control: the same setup is accepted)', () => {
        const development = {
          ...base,
          STORAGE_DRIVER: 'postgres',
          DATABASE_URL: 'postgres://app@db/app',
          OBJECT_STORAGE_DRIVER: 's3',
          REPORTS_BUCKET: 'a-bucket',
          LEDGER_VERIFIER_DATABASE_URL: 'postgres://verifier@db/app',
          SYNTHETIC_ASSESSMENT: 'enabled',
          SYNTHETIC_KNOWLEDGE_DIR: '/synthetic',
          BUILD_VERSION: 'b1',
        };
        expect(loadEnv(development).SYNTHETIC_ASSESSMENT).toBe('enabled');
        expect(() => loadEnv({ ...development, LEDGER_VERIFIER_DATABASE_URL: undefined })).toThrow(/LEDGER_VERIFIER_DATABASE_URL.*SYNTHETIC_ASSESSMENT=enabled/);
        expect(() => loadEnv({ ...development, STORAGE_DRIVER: 'memory', LEDGER_VERIFIER_DATABASE_URL: undefined })).toThrow(/SYNTHETIC_ASSESSMENT.*STORAGE_DRIVER=postgres/);
        expect(() => loadEnv({ ...development, OBJECT_STORAGE_DRIVER: 'memory', REPORTS_BUCKET: undefined })).toThrow(/SYNTHETIC_ASSESSMENT.*OBJECT_STORAGE_DRIVER=s3/);
      });

      it('does not let a knowledge directory be set while it is off, and refuses a value that is not enabled or disabled', () => {
        expect(() => loadEnv({ ...production, SYNTHETIC_KNOWLEDGE_DIR: '/synthetic' })).toThrow(/SYNTHETIC_KNOWLEDGE_DIR.*SYNTHETIC_ASSESSMENT=enabled/);
        expect(() => loadEnv({ ...switched, SYNTHETIC_ASSESSMENT: 'yes' })).toThrow(/SYNTHETIC_ASSESSMENT/);
      });

      describe('which knowledge it reads (spec 044 K2, decision K2-D1)', () => {
        const signed = { ...switched, ASSESSMENT_KNOWLEDGE: 'signed', SIGNED_KNOWLEDGE_DIR: '/signed', KNOWLEDGE_SIGNER_KEYS: '{}' };

        it('reads the synthetic set by default, and accepts signed with its directory and signer keys, with or without the synthetic directory (control)', () => {
          expect(loadEnv(switched).ASSESSMENT_KNOWLEDGE).toBe('synthetic');
          expect(loadEnv(signed)).toMatchObject({ ASSESSMENT_KNOWLEDGE: 'signed', SIGNED_KNOWLEDGE_DIR: '/signed' });
          expect(loadEnv({ ...signed, SYNTHETIC_KNOWLEDGE_DIR: undefined }).ASSESSMENT_KNOWLEDGE).toBe('signed');
        });

        it.each([
          ['no signed directory', { SIGNED_KNOWLEDGE_DIR: undefined }, /SIGNED_KNOWLEDGE_DIR.*required/],
          ['no signer keys', { KNOWLEDGE_SIGNER_KEYS: undefined }, /KNOWLEDGE_SIGNER_KEYS.*ASSESSMENT_KNOWLEDGE=signed/],
          ['a value that is neither synthetic nor signed', { ASSESSMENT_KNOWLEDGE: 'real' }, /ASSESSMENT_KNOWLEDGE/],
        ])('refuses signed with %s', (_name, over, message) => {
          expect(() => loadEnv({ ...signed, ...over })).toThrow(message);
        });

        it('refuses a signed directory beside the synthetic set, and signed or a signed directory while the assessment is off', () => {
          expect(() => loadEnv({ ...switched, SIGNED_KNOWLEDGE_DIR: '/signed' })).toThrow(/SIGNED_KNOWLEDGE_DIR.*ASSESSMENT_KNOWLEDGE=signed/);
          expect(() => loadEnv({ ...production, ASSESSMENT_KNOWLEDGE: 'signed' })).toThrow(/ASSESSMENT_KNOWLEDGE.*SYNTHETIC_ASSESSMENT=enabled/);
          expect(() => loadEnv({ ...production, SIGNED_KNOWLEDGE_DIR: '/signed' })).toThrow(/SIGNED_KNOWLEDGE_DIR.*SYNTHETIC_ASSESSMENT=enabled/);
        });
      });
    });

    describe('the gene modifier lists (spec 045 N1)', () => {
      const withLists = {
        ...production,
        SYNTHETIC_ASSESSMENT: 'enabled',
        SYNTHETIC_KNOWLEDGE_DIR: '/synthetic',
        BUILD_VERSION: 'sha256-abcdef012345',
        KNOWLEDGE_SIGNER_KEYS: '{}',
        GENE_MODIFIERS_DIR: '/gene-modifiers',
      };

      it('is unset by default, and accepted with signer keys and the assessment on (control for each refusal below)', () => {
        expect(loadEnv(production).GENE_MODIFIERS_DIR).toBeUndefined();
        expect(loadEnv(withLists).GENE_MODIFIERS_DIR).toBe('/gene-modifiers');
      });

      it('needs the signer keys, because the lists load under the production rules', () => {
        expect(() => loadEnv({ ...withLists, KNOWLEDGE_SIGNER_KEYS: undefined })).toThrow(/GENE_MODIFIERS_DIR.*needs KNOWLEDGE_SIGNER_KEYS/);
      });

      it('is refused while neither the assessment nor the pipeline is on, since nothing could read it', () => {
        const off = { ...production, KNOWLEDGE_SIGNER_KEYS: '{}', GENE_MODIFIERS_DIR: '/gene-modifiers' };
        expect(() => loadEnv(off)).toThrow(/GENE_MODIFIERS_DIR.*can only be set when SYNTHETIC_ASSESSMENT=enabled or LAB_REPORT_PIPELINE=enabled/);
      });

      it('must be its own directory, never the knowledge the assessment or the pipeline reads, however the path is written', () => {
        for (const same of ['/synthetic', '/synthetic/', '/gene-modifiers/../synthetic']) {
          expect(() => loadEnv({ ...withLists, GENE_MODIFIERS_DIR: same })).toThrow(/GENE_MODIFIERS_DIR.*must be its own directory, not SYNTHETIC_KNOWLEDGE_DIR/);
        }
        const pipeline = {
          ...base,
          STORAGE_DRIVER: 'postgres',
          DATABASE_URL: 'postgres://app@db/app',
          LEDGER_VERIFIER_DATABASE_URL: 'postgres://verifier@db/app',
          LAB_REPORT_PIPELINE: 'enabled',
          LAB_REPORT_FIXTURES_DIR: '/f',
          KNOWLEDGE_DIR: '/k',
          BUILD_VERSION: 'b1',
          KNOWLEDGE_SIGNER_KEYS: '{}',
          GENE_MODIFIERS_DIR: '/gene-modifiers',
        };
        const signed = { ...withLists, ASSESSMENT_KNOWLEDGE: 'signed', SIGNED_KNOWLEDGE_DIR: '/signed' };
        expect(loadEnv(signed).GENE_MODIFIERS_DIR).toBe('/gene-modifiers');
        expect(() => loadEnv({ ...signed, GENE_MODIFIERS_DIR: '/signed' })).toThrow(/GENE_MODIFIERS_DIR.*must be its own directory, not SIGNED_KNOWLEDGE_DIR/);
        expect(loadEnv(pipeline).GENE_MODIFIERS_DIR).toBe('/gene-modifiers');
        expect(() => loadEnv({ ...pipeline, GENE_MODIFIERS_DIR: '/k' })).toThrow(/GENE_MODIFIERS_DIR.*must be its own directory, not KNOWLEDGE_DIR/);
      });
    });

    it.each([
      ['the shared-secret verifier', { AUTH_VERIFIER: 'hmac', JWT_SECRET: 'x'.repeat(40) }, /AUTH_VERIFIER/],
      ["an issuer override (it could point at an attacker's keys)", { COGNITO_ISSUER: 'https://evil.example.com' }, /COGNITO_ISSUER/],
      ['a key-set override', { COGNITO_JWKS_URI: 'https://evil.example.com/jwks.json' }, /COGNITO_ISSUER/],
      ['the in-memory database', { STORAGE_DRIVER: 'memory' }, /STORAGE_DRIVER/],
      ['in-memory file storage', { OBJECT_STORAGE_DRIVER: 'memory' }, /OBJECT_STORAGE_DRIVER/],
      ['an unencrypted database connection', { DATABASE_SSL: 'disable' }, /DATABASE_SSL/],
      ['a plain-http CORS origin', { CORS_ALLOWED_ORIGINS: 'http://app.example.com' }, /CORS_ALLOWED_ORIGINS/],
      ['rate limiting switched off', { RATE_LIMIT_ENABLED: 'false' }, /RATE_LIMIT_ENABLED.*production/],
      ['an unset proxy setting (it would defeat or poison the address limit)', { TRUST_PROXY_HOPS: undefined }, /TRUST_PROXY_HOPS.*production/],
      ['a missing invitation digest key', { INVITATION_DIGEST_KEY: undefined }, /INVITATION_DIGEST_KEY.*production/],
      ['a malformed invitation digest key', { INVITATION_DIGEST_KEY: 'short' }, /INVITATION_DIGEST_KEY/],
      ['a missing identifier digest key', { IDENTIFIER_DIGEST_KEY: undefined }, /IDENTIFIER_DIGEST_KEY.*production/],
      ['a malformed identifier digest key', { IDENTIFIER_DIGEST_KEY: 'short' }, /IDENTIFIER_DIGEST_KEY/],
      // Spec 025 PD-3: patient identity is wrapped by KMS in a deployed build. The local provider is for development and tests only.
      ['no KMS key for patient identity', { PATIENT_FIELD_KMS_KEY_ID: undefined }, /PATIENT_FIELD_KMS_KEY_ID.*production/],
      ['the local patient-key provider (a wrapping key held in the environment)', { PATIENT_FIELD_LOCAL_KEY: 'ef'.repeat(32) }, /PATIENT_FIELD_LOCAL_KEY.*(both|production)/],
      [
        'the local patient-key provider INSTEAD of the KMS key',
        { PATIENT_FIELD_KMS_KEY_ID: undefined, PATIENT_FIELD_LOCAL_KEY: 'ef'.repeat(32) },
        /PATIENT_FIELD_LOCAL_KEY.*production/,
      ],
      ['a KMS endpoint override', { KMS_ENDPOINT: 'http://127.0.0.1:5593' }, /KMS_ENDPOINT.*production/],
      ['no listener certificate (the load balancer would reach the task in clear text)', { TLS_CERT_PEM: undefined, TLS_KEY_PEM: undefined }, /TLS_CERT_PEM.*production/],
      ['a listener certificate without its key', { TLS_KEY_PEM: undefined }, /TLS_KEY_PEM/],
      ['a missing ledger verifier login', { LEDGER_VERIFIER_DATABASE_URL: undefined }, /LEDGER_VERIFIER_DATABASE_URL.*production/],
      // Refused on its own, not only because it needs the pipeline: the pipeline is off here, and the message names production.
      ['queued evaluation requests (H4)', { EVALUATION_REQUESTS: 'enabled', EVALUATION_EXECUTION_PROFILE: SYNTHETIC_PROFILE }, /EVALUATION_REQUESTS.*production/],
      [
        'the synthetic lab-report pipeline',
        { LAB_REPORT_PIPELINE: 'enabled', LAB_REPORT_FIXTURES_DIR: '/some/recorded/pdfs', KNOWLEDGE_DIR: '/k', BUILD_VERSION: 'b1' },
        /LAB_REPORT_PIPELINE.*production/,
      ],
    ])('refuses %s', (_name, change, message) => {
      expect(() => loadEnv({ ...production, ...change })).toThrow(message);
    });
  });

  describe('patient identity key provider (spec 025)', () => {
    it('needs nothing outside production: the local provider with its fixed non-secret key is the default', () => {
      const env = loadEnv({ ...base });
      expect(env.PATIENT_FIELD_KMS_KEY_ID).toBeUndefined();
      expect(env.PATIENT_FIELD_LOCAL_KEY).toBeUndefined();
    });

    it('accepts a local key (64 lower-case hex) or a KMS key id outside production, and a KMS endpoint for an emulator', () => {
      expect(loadEnv({ ...base, PATIENT_FIELD_LOCAL_KEY: 'ab'.repeat(32) }).PATIENT_FIELD_LOCAL_KEY).toBe('ab'.repeat(32));
      expect(loadEnv({ ...base, PATIENT_FIELD_KMS_KEY_ID: 'alias/synthetic-patient-fields', KMS_ENDPOINT: 'http://127.0.0.1:5593' }).KMS_ENDPOINT).toBe('http://127.0.0.1:5593');
    });

    it.each([
      ['a short local key', { PATIENT_FIELD_LOCAL_KEY: 'short' }, /PATIENT_FIELD_LOCAL_KEY/],
      ['an upper-case local key', { PATIENT_FIELD_LOCAL_KEY: 'AB'.repeat(32) }, /PATIENT_FIELD_LOCAL_KEY/],
      ['an empty KMS key id', { PATIENT_FIELD_KMS_KEY_ID: '' }, /PATIENT_FIELD_KMS_KEY_ID/],
      ['both providers at once (it would be ambiguous which one wraps)', { PATIENT_FIELD_KMS_KEY_ID: 'alias/x', PATIENT_FIELD_LOCAL_KEY: 'ab'.repeat(32) }, /cannot both be set/],
    ])('refuses %s', (_name, change, message) => {
      expect(() => loadEnv({ ...base, ...change })).toThrow(message);
    });

    it('never puts a key value in its error text', () => {
      const secret = 'zz'.repeat(32);
      try {
        loadEnv({ ...base, PATIENT_FIELD_LOCAL_KEY: secret });
        throw new Error('expected a refusal');
      } catch (error) {
        expect((error as Error).message).toMatch(/PATIENT_FIELD_LOCAL_KEY/);
        expect((error as Error).message).not.toContain(secret);
      }
    });
  });

  describe('the lab-report pipeline switch', () => {
    const database = { STORAGE_DRIVER: 'postgres', DATABASE_URL: 'postgres://app@db/app', LEDGER_VERIFIER_DATABASE_URL: 'postgres://verifier@db/app' };
    const fixtures = { LAB_REPORT_FIXTURES_DIR: '/some/recorded/pdfs', KNOWLEDGE_DIR: '/some/knowledge', BUILD_VERSION: 'build-1' };

    it('is off by default, and "disabled" is the only way it stays off', () => {
      expect(loadEnv({ ...base }).LAB_REPORT_PIPELINE).toBe('disabled');
      expect(loadEnv({ ...base, LAB_REPORT_PIPELINE: 'disabled' }).LAB_REPORT_PIPELINE).toBe('disabled');
    });

    it('can be enabled with the real database outside production', () => {
      expect(loadEnv({ ...base, ...database, ...fixtures, LAB_REPORT_PIPELINE: 'enabled' }).LAB_REPORT_PIPELINE).toBe('enabled');
    });

    it.each(['LAB_REPORT_FIXTURES_DIR', 'KNOWLEDGE_DIR', 'BUILD_VERSION'])('needs %s when enabled (there is no default), and does not need it while off', (name) => {
      const without = Object.fromEntries(Object.entries(fixtures).filter(([key]) => key !== name));
      expect(() => loadEnv({ ...base, ...database, ...without, LAB_REPORT_PIPELINE: 'enabled' })).toThrow(new RegExp(name));
      expect(() => loadEnv({ ...base, ...database, ...without, [name]: '', LAB_REPORT_PIPELINE: 'enabled' })).toThrow(new RegExp(name));
      expect(loadEnv({ ...base })[name as 'BUILD_VERSION']).toBeUndefined();
    });

    it('validates the build version and bounds the reader concurrency (default 2, 1 to 16)', () => {
      for (const bad of ['', 'has space', 'x'.repeat(65), 'semi;colon'])
        expect(() => loadEnv({ ...base, ...database, ...fixtures, BUILD_VERSION: bad, LAB_REPORT_PIPELINE: 'enabled' })).toThrow(/BUILD_VERSION/);
      expect(loadEnv({ ...base }).LAB_REPORT_MAX_CONCURRENT_READS).toBe(2);
      for (const bad of ['0', '17', 'many', '1.5']) expect(() => loadEnv({ ...base, LAB_REPORT_MAX_CONCURRENT_READS: bad })).toThrow(/LAB_REPORT_MAX_CONCURRENT_READS/);
      expect(loadEnv({ ...base, LAB_REPORT_MAX_CONCURRENT_READS: '16' }).LAB_REPORT_MAX_CONCURRENT_READS).toBe(16);
    });

    it('is refused with the in-memory store (the ledger has no in-memory version)', () => {
      expect(() => loadEnv({ ...base, LAB_REPORT_PIPELINE: 'enabled' })).toThrow(/LAB_REPORT_PIPELINE.*postgres/);
    });

    it.each(['yes', 'true', 'ENABLED', '1', ''])('rejects the value %j instead of guessing', (value) => {
      expect(() => loadEnv({ ...base, ...database, ...fixtures, LAB_REPORT_PIPELINE: value })).toThrow(/LAB_REPORT_PIPELINE/);
    });

    describe('queued evaluation requests (EVALUATION_REQUESTS, H4)', () => {
      const pipeline = { ...base, ...database, ...fixtures, LAB_REPORT_PIPELINE: 'enabled' };

      it('is off by default, and needs no profile while off', () => {
        expect(loadEnv({ ...base }).EVALUATION_REQUESTS).toBe('disabled');
        expect(loadEnv({ ...pipeline }).EVALUATION_REQUESTS).toBe('disabled');
      });

      it('can be enabled outside production with the pipeline on and a valid execution profile', () => {
        expect(loadEnv({ ...pipeline, EVALUATION_REQUESTS: 'enabled', EVALUATION_EXECUTION_PROFILE: SYNTHETIC_PROFILE }).EVALUATION_REQUESTS).toBe('enabled');
      });

      it('needs the lab-report pipeline', () => {
        expect(() => loadEnv({ ...base, ...database, EVALUATION_REQUESTS: 'enabled', EVALUATION_EXECUTION_PROFILE: SYNTHETIC_PROFILE })).toThrow(
          /EVALUATION_REQUESTS.*LAB_REPORT_PIPELINE=enabled/,
        );
      });

      it.each([
        ['missing', undefined],
        ['not JSON', 'not-json-synthetic'],
        ['not a profile', JSON.stringify({ version: 'evaluation-execution-profile/1' })],
        ['carrying a provider setting', JSON.stringify({ ...JSON.parse(SYNTHETIC_PROFILE), provider: 'bedrock' })],
      ])('refuses an execution profile that is %s, and never echoes it', (_name, value) => {
        const attempt = () => loadEnv({ ...pipeline, EVALUATION_REQUESTS: 'enabled', EVALUATION_EXECUTION_PROFILE: value });
        expect(attempt).toThrow(/EVALUATION_EXECUTION_PROFILE/);
        if (value) expect(attempt).not.toThrow(/not-json-synthetic|bedrock|c{64}/);
      });

      it.each(['yes', 'true', 'ENABLED', '1', ''])('rejects the value %j instead of guessing', (value) => {
        expect(() => loadEnv({ ...pipeline, EVALUATION_REQUESTS: value, EVALUATION_EXECUTION_PROFILE: SYNTHETIC_PROFILE })).toThrow(/EVALUATION_REQUESTS/);
      });

      // No worker can act for the requester under an issuer capability yet: a request queued while the API uses one would be answered with less proof.
      it('is refused while the session issuer is in use, and never echoes its address', () => {
        const attempt = () => loadEnv({ ...pipeline, EVALUATION_REQUESTS: 'enabled', EVALUATION_EXECUTION_PROFILE: SYNTHETIC_PROFILE, ISSUER_URL: 'http://session-issuer:8082' });
        expect(attempt).toThrow(/EVALUATION_REQUESTS.*ISSUER_URL/);
        expect(attempt).not.toThrow(/session-issuer|8082/);
      });

      // Spec 012 (plan D4): the refusal lifts only when the person enabling it states that the worker acts under issuer capabilities.
      it('is allowed beside the issuer with EVALUATION_REQUESTS_WORKER_BINDING=capability, and only with that value', () => {
        const queued = { ...pipeline, EVALUATION_REQUESTS: 'enabled', EVALUATION_EXECUTION_PROFILE: SYNTHETIC_PROFILE, ISSUER_URL: 'http://session-issuer:8082' };
        expect(loadEnv({ ...queued, EVALUATION_REQUESTS_WORKER_BINDING: 'capability' }).EVALUATION_REQUESTS).toBe('enabled');
        expect(() => loadEnv({ ...queued, EVALUATION_REQUESTS_WORKER_BINDING: 'none' })).toThrow(/EVALUATION_REQUESTS.*ISSUER_URL/);
        expect(() => loadEnv({ ...queued, EVALUATION_REQUESTS_WORKER_BINDING: 'yes' })).toThrow(/EVALUATION_REQUESTS_WORKER_BINDING/);
        expect(loadEnv({ ...pipeline }).EVALUATION_REQUESTS_WORKER_BINDING).toBe('none');
      });

      it('leaves the issuer alone while queued evaluation is off (control)', () => {
        expect(loadEnv({ ...pipeline, ISSUER_URL: 'http://session-issuer:8082' }).ISSUER_URL).toBe('http://session-issuer:8082');
      });
    });

    it('bounds the download link lifetime to 60 to 600 seconds, default 120', () => {
      expect(loadEnv({ ...base }).DOWNLOAD_URL_TTL_SECONDS).toBe(120);
      for (const bad of ['59', '601', 'abc']) expect(() => loadEnv({ ...base, DOWNLOAD_URL_TTL_SECONDS: bad })).toThrow(/DOWNLOAD_URL_TTL_SECONDS/);
      expect(loadEnv({ ...base, DOWNLOAD_URL_TTL_SECONDS: '600' }).DOWNLOAD_URL_TTL_SECONDS).toBe(600);
    });
  });
  describe('the ledger watch settings', () => {
    const database = { STORAGE_DRIVER: 'postgres', DATABASE_URL: 'postgres://app@db/app' };
    const verifier = { LEDGER_VERIFIER_DATABASE_URL: 'postgres://verifier@db/app' };

    it('is optional outside production and the pipeline, with a 20 s startup budget and a daily full check by default', () => {
      const env = loadEnv({ ...base });
      expect(env.LEDGER_VERIFIER_DATABASE_URL).toBeUndefined();
      expect(env.LEDGER_STARTUP_BUDGET_MS).toBe(20_000);
      expect(env.LEDGER_FULL_VERIFY_INTERVAL_HOURS).toBe(24);
    });

    it('is required when the pipeline is enabled (the log must be watched while it is written)', () => {
      const pipeline = { ...base, ...database, LAB_REPORT_PIPELINE: 'enabled', LAB_REPORT_FIXTURES_DIR: '/f', KNOWLEDGE_DIR: '/k', BUILD_VERSION: 'b1' };
      expect(() => loadEnv(pipeline)).toThrow(/LEDGER_VERIFIER_DATABASE_URL.*LAB_REPORT_PIPELINE=enabled/);
      expect(loadEnv({ ...pipeline, ...verifier }).LEDGER_VERIFIER_DATABASE_URL).toBe(verifier.LEDGER_VERIFIER_DATABASE_URL);
    });

    it("must be a different login from the application's, and needs the real database", () => {
      expect(() => loadEnv({ ...base, ...database, LEDGER_VERIFIER_DATABASE_URL: database.DATABASE_URL })).toThrow(/LEDGER_VERIFIER_DATABASE_URL.*not the application login/);
      expect(() => loadEnv({ ...base, ...verifier })).toThrow(/LEDGER_VERIFIER_DATABASE_URL.*STORAGE_DRIVER=postgres/);
    });

    it('never puts a connection string in the error text', () => {
      let text = '';
      try {
        loadEnv({ ...base, ...database, LEDGER_VERIFIER_DATABASE_URL: database.DATABASE_URL });
      } catch (error) {
        text = (error as Error).message;
      }
      expect(text).toMatch(/LEDGER_VERIFIER_DATABASE_URL/);
      expect(text).not.toContain('postgres://');
    });

    it('bounds the startup budget (1 s to 5 min) and the interval (0 to 168 hours; 0 turns the timer off)', () => {
      for (const bad of ['999', '300001', 'soon', '1.5']) expect(() => loadEnv({ ...base, LEDGER_STARTUP_BUDGET_MS: bad })).toThrow(/LEDGER_STARTUP_BUDGET_MS/);
      for (const bad of ['-1', '169', 'daily', '1.5']) expect(() => loadEnv({ ...base, LEDGER_FULL_VERIFY_INTERVAL_HOURS: bad })).toThrow(/LEDGER_FULL_VERIFY_INTERVAL_HOURS/);
      expect(loadEnv({ ...base, LEDGER_STARTUP_BUDGET_MS: '1000', LEDGER_FULL_VERIFY_INTERVAL_HOURS: '0' })).toMatchObject({
        LEDGER_STARTUP_BUDGET_MS: 1000,
        LEDGER_FULL_VERIFY_INTERVAL_HOURS: 0,
      });
    });
  });

  describe('rate limiting settings', () => {
    it('is on by default, with 300 per address and 120 / 30 / 10 per person per minute, and no proxy trusted', () => {
      const env = loadEnv({ ...base });
      expect(env).toMatchObject({
        RATE_LIMIT_ENABLED: true,
        RATE_LIMIT_IP_PER_MINUTE: 300,
        RATE_LIMIT_READ_PER_MINUTE: 120,
        RATE_LIMIT_WRITE_PER_MINUTE: 30,
        RATE_LIMIT_EXPENSIVE_PER_MINUTE: 10,
      });
      expect(env.TRUST_PROXY_HOPS).toBeUndefined();
    });

    it('accepts explicit values, including 0 proxies (nothing in front)', () => {
      expect(loadEnv({ ...base, RATE_LIMIT_ENABLED: 'false', RATE_LIMIT_READ_PER_MINUTE: '5', TRUST_PROXY_HOPS: '0' })).toMatchObject({
        RATE_LIMIT_ENABLED: false,
        RATE_LIMIT_READ_PER_MINUTE: 5,
        TRUST_PROXY_HOPS: 0,
      });
    });

    it.each(['RATE_LIMIT_IP_PER_MINUTE', 'RATE_LIMIT_READ_PER_MINUTE', 'RATE_LIMIT_WRITE_PER_MINUTE', 'RATE_LIMIT_EXPENSIVE_PER_MINUTE'])(
      'bounds %s to 1 through 100000',
      (name) => {
        for (const bad of ['0', '-1', '100001', 'lots', '1.5']) expect(() => loadEnv({ ...base, [name]: bad })).toThrow(new RegExp(name));
        expect(loadEnv({ ...base, [name]: '1' })[name as 'RATE_LIMIT_IP_PER_MINUTE']).toBe(1);
      },
    );

    it('bounds TRUST_PROXY_HOPS to 0 through 5 and rejects a boolean-looking value for the switch', () => {
      for (const bad of ['-1', '6', 'one', '1.5']) expect(() => loadEnv({ ...base, TRUST_PROXY_HOPS: bad })).toThrow(/TRUST_PROXY_HOPS/);
      for (const bad of ['yes', '1', '', 'ON']) expect(() => loadEnv({ ...base, RATE_LIMIT_ENABLED: bad })).toThrow(/RATE_LIMIT_ENABLED/);
    });
  });

  describe('the session issuer address (ISSUER_URL, DATA-01)', () => {
    const production = {
      NODE_ENV: 'production',
      AUTH_VERIFIER: 'cognito',
      COGNITO_REGION: 'us-east-2',
      COGNITO_USER_POOL_ID: 'us-east-2_AbCdEf123',
      COGNITO_APP_CLIENT_ID: 'client123',
      STORAGE_DRIVER: 'postgres',
      DATABASE_URL: 'postgres://app@db/app',
      DATABASE_SSL: 'require',
      OBJECT_STORAGE_DRIVER: 's3',
      REPORTS_BUCKET: 'a-bucket',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com',
      LEDGER_VERIFIER_DATABASE_URL: 'postgres://verifier@db/app',
      TRUST_PROXY_HOPS: '1',
      INVITATION_DIGEST_KEY: 'ab'.repeat(32),
      IDENTIFIER_DIGEST_KEY: 'cd'.repeat(32),
      PATIENT_FIELD_KMS_KEY_ID: 'alias/synthetic-patient-fields',
      TLS_CERT_PEM: 'synthetic-cert-pem',
      TLS_KEY_PEM: 'synthetic-key-pem',
    };

    it("is unset by default, which keeps today's behaviour (no issuer is asked), in development and in production", () => {
      expect(loadEnv({ ...base }).ISSUER_URL).toBeUndefined();
      expect(loadEnv(production).ISSUER_URL).toBeUndefined();
    });

    it('accepts the Service Connect name the deployed service uses, and a loopback address for tests', () => {
      expect(loadEnv({ ...base, ISSUER_URL: 'http://session-issuer:8082' }).ISSUER_URL).toBe('http://session-issuer:8082');
      expect(loadEnv({ ...production, ISSUER_URL: 'http://session-issuer:8082' }).ISSUER_URL).toBe('http://session-issuer:8082');
      expect(loadEnv({ ...base, ISSUER_URL: 'http://127.0.0.1:41234' }).ISSUER_URL).toBe('http://127.0.0.1:41234');
    });

    it.each([
      ['an empty value (it would silently turn the issuer off)', ''],
      ['a bare host', 'session-issuer:8082'],
      ['another scheme', 'ftp://session-issuer'],
      ['credentials', 'http://caller:secret@session-issuer:8082'],
      ['a query', 'http://session-issuer:8082/?x=1'],
      ['a fragment', 'http://session-issuer:8082/#x'],
      ['a path', 'http://session-issuer:8082/v1'],
    ])('refuses %s at start-up, in development and in production, naming the setting', (_name, value) => {
      expect(() => loadEnv({ ...base, ISSUER_URL: value })).toThrow(/ISSUER_URL/);
      expect(() => loadEnv({ ...production, ISSUER_URL: value })).toThrow(/ISSUER_URL/);
    });

    it('never repeats the value in the message, so credentials in it are not printed', () => {
      const marker = `sentinel-${Math.random().toString(16).slice(2, 14)}`;
      for (const value of [`http://caller:${marker}@host-${marker}:8082`, `http://host-${marker}/?token=${marker}`, `ftp://${marker}`]) {
        let message = '';
        try {
          loadEnv({ ...base, ISSUER_URL: value });
        } catch (e) {
          message = (e as Error).message;
        }
        expect(message).toMatch(/ISSUER_URL/);
        expect(message).not.toContain(marker);
      }
    });
  });
});
