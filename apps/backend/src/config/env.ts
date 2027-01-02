import { resolve } from 'node:path';
import { z } from 'zod';
import { bedrockRoute, type ProfileAllowlistEntry } from '@telesphoros/ai-service';
import { evaluationExecutionProfileSchema } from '@telesphoros/shared-types';

export const ENV = Symbol('ENV');

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

/** True for a JSON execution profile (H1's strict schema). The value is never put in a message. */
const isExecutionProfile = (value: string | undefined) => {
  try {
    return value !== undefined && evaluationExecutionProfileSchema.safeParse(JSON.parse(value)).success;
  } catch {
    return false;
  }
};

const isOrigin = (value: string) => {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
};

/**
 * TLS parameters in a database URL, by name. db/tls.ts refuses the same names when a connection is built (a test pins the two together). This file
 * cannot import it: it is also loaded on its own, by the infrastructure guard that checks the deployed task environment against it.
 */
const urlTlsParameterNames = (url: string): string[] => {
  try {
    return [...new Set([...new URL(url).searchParams.keys()].filter((name) => /^(ssl|uselibpqcompat)/i.test(name)))];
  } catch {
    return []; // an unreadable URL is refused where the connection is built, without quoting it
  }
};

/**
 * Why ISSUER_URL is unusable, or undefined if it is fine. The message names the rule and never the value (the value can carry credentials). The same rule is
 * `checkIssuerBaseUrl` in issuer/issuer-http-client.ts, which this file cannot import (it is loaded on its own) and which cannot import this (it may reach the
 * issuer port only); a test holds the two to one table of accepted and refused values.
 */
export function issuerUrlProblem(value: string): string | undefined {
  if (value !== value.trim() || /[\s?#]/.test(value)) return 'must be an absolute http(s) URL with no spaces, query or fragment';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'must be an absolute http(s) URL';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'must use http or https';
  if (!url.hostname) return 'must name a host';
  if (url.username || url.password) return 'must not carry credentials';
  if (url.pathname !== '/') return 'must not have a path';
  return undefined;
}

export const envSchema = z
  .object({
    // No default: a missing setting must not mean development, which skips every production refusal below (audit 2026-10-27, A1).
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    // The API's own certificate and key (PEM), so the load balancer reaches the task over TLS (audit FE-02). Both or neither; required in production.
    TLS_CERT_PEM: z.string().min(1).optional(),
    TLS_KEY_PEM: z.string().min(1).optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    /**
     * `cognito`: verify Amazon Cognito access tokens against the user pool's published keys (the only
     * option allowed in production). `hmac`: development/test only, a shared secret.
     */
    AUTH_VERIFIER: z.enum(['hmac', 'cognito']).default('hmac'),
    JWT_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
    JWT_ISSUER: z.string().min(1).default('telesphoros-dev'),
    JWT_AUDIENCE: z.string().min(1).default('telesphoros-api'),
    COGNITO_REGION: z.string().min(1).optional(),
    COGNITO_USER_POOL_ID: z
      .string()
      .regex(/^[\w-]+_[0-9A-Za-z]+$/, 'must look like us-east-2_AbCdEfGhI')
      .optional(),
    COGNITO_APP_CLIENT_ID: z.string().min(1).optional(),
    /** Local development against the fake identity provider ONLY. Refused in production. */
    COGNITO_ISSUER: z.url().optional(),
    COGNITO_JWKS_URI: z.url().optional(),

    /** Browser origins allowed to call the API, comma separated. Empty (the default) means no cross-origin access. */
    CORS_ALLOWED_ORIGINS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .refine((origins) => origins.every(isOrigin), 'each entry must be an origin like https://app.example.com (no path, no trailing slash)'),

    /** `memory` keeps data in process (tests, quick demos). `postgres` is the real store. */
    STORAGE_DRIVER: z.enum(['memory', 'postgres']).default('memory'),
    /** Connection string for the APPLICATION role (a member of telesphoros_app), never the owner. */
    DATABASE_URL: z.string().min(1).optional(),
    DATABASE_SSL: z.enum(['disable', 'require']).default('disable'),
    /**
     * The most connections one API process holds as the application login. Every API task multiplies it: Terraform adds it up against the
     * database's limit (infrastructure/terraform/database-connections.tf), so change it there, not only here.
     */
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),

    /** Where report files live. `s3` also covers S3-compatible servers (MinIO) via S3_ENDPOINT. */
    OBJECT_STORAGE_DRIVER: z.enum(['memory', 's3']).default('memory'),
    REPORTS_BUCKET: z.string().min(3).optional(),
    AWS_REGION: z.string().min(1).default('us-east-2'),
    S3_ENDPOINT: z.url().optional(),
    S3_FORCE_PATH_STYLE: booleanString.default(false),
    /** How long a download link for a stored report lives. Short on purpose: a link is a bearer credential and is never revoked early. */
    DOWNLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(600).default(120),

    /**
     * The lab-report pipeline (capture, review, evaluation) is a synthetic, non-production integration. Off unless switched on here,
     * and refused in production (see below). While `disabled` the routes answer 503 PIPELINE_DISABLED and nothing is read or written.
     */
    LOCAL_STORAGE_RUN_ID: z.uuid().optional(),
    LOCAL_UPLOAD_CLEANUP_GRACE_SECONDS: z.coerce.number().int().min(0).max(604800).default(86400),
    LAB_REPORT_PIPELINE: z.enum(['disabled', 'enabled']).default('disabled'),
    /**
     * Synthetic assessment of stored structured revisions (spec 032 S3): the one switch that lets an environment holding ONLY synthetic data (the
     * synthetic staging) review, assess and read assessments of stored structured laboratory revisions, without the lab-report pipeline. It unlocks the
     * structured-preview routes, the assessment route and the evaluation reads, and nothing else. It is a declaration that no real patient data is held,
     * set by the infrastructure of that one environment; nothing here can prove it. It never names real data: the origin it gives is `synthetic`.
     */
    SYNTHETIC_ASSESSMENT: z.enum(['disabled', 'enabled']).default('disabled'),
    /**
     * Help's model answers (spec 053 C3b, help-lane.md FR-H11): the switch of POST /help/answer. Off by default; while off the route answers 503 HELP_MODEL_OFF,
     * and the AI assistance page answers from its curated articles. Spec 053 C4b: enabled, it needs the model's settings below and caps above 0, and the
     * backend builds the Bedrock port only when the founder's clinical hold is also lifted (src/help/clinical-hold.ts). Production is refused by Terraform.
     */
    HELP_MODEL: z.enum(['disabled', 'enabled']).default('disabled'),
    /** The pinned Bedrock model id, or an allow-listed geographic profile's id (spec 003 FR-016). Required when HELP_MODEL is enabled, refused otherwise. */
    HELP_MODEL_ID: z.string().min(1).optional(),
    /** The only region Help's model may be called in: `us-east-2` (FR-016). Required when HELP_MODEL is enabled, refused otherwise. */
    HELP_MODEL_REGION: z.string().min(1).optional(),
    /** The founder's FR-016 entry for a geographic profile, as JSON; only with a profile id. Refused when HELP_MODEL is disabled. */
    HELP_MODEL_PROFILE_ALLOWLIST: z.string().min(1).optional(),
    /** The help lane's own caps (FR-H10): model calls per organization per UTC day, and for the whole fleet per UTC month. 0 admits none; C4 sets them. */
    HELP_MODEL_TENANT_DAILY_CAP: z.coerce.number().int().min(0).max(100000).default(0),
    HELP_MODEL_FLEET_MONTHLY_CAP: z.coerce.number().int().min(0).max(10000000).default(0),
    /** The synthetic knowledge the assessment evaluates against, loaded once at start. Required when SYNTHETIC_ASSESSMENT is enabled; never the pipeline's knowledge. */
    SYNTHETIC_KNOWLEDGE_DIR: z.string().min(1).optional(),
    /**
     * Which knowledge the synthetic assessment reads (spec 044 K2, decision K2-D1): `synthetic` (the default) reads SYNTHETIC_KNOWLEDGE_DIR; `signed`
     * reads SIGNED_KNOWLEDGE_DIR instead, under the production rules (reviewed, real, two valid signatures from KNOWLEDGE_SIGNER_KEYS). One set at a
     * time, never mixed. The patients stay synthetic either way: this chooses the guidelines, never the data.
     */
    ASSESSMENT_KNOWLEDGE: z.enum(['synthetic', 'signed']).default('synthetic'),
    /** The signed, real knowledge the assessment reads when ASSESSMENT_KNOWLEDGE=signed. Never the pipeline's KNOWLEDGE_DIR. */
    SIGNED_KNOWLEDGE_DIR: z.string().min(1).optional(),
    // Rollout fence: reads stay available; enable writes only after migration and compatible services are confirmed.
    MEDICATION_WRITES: z.enum(['disabled', 'enabled']).default('disabled'),
    FOLLOWUP_WRITES: z.enum(['disabled', 'enabled']).default('disabled'),
    TREATMENT_EPISODE_WRITES: z.enum(['disabled', 'enabled']).default('disabled'),
    /** Directory of recorded PDFs and their text for the TEST-ONLY text runner. Required when the pipeline is enabled; there is no default. */
    LAB_REPORT_FIXTURES_DIR: z.string().min(1).optional(),
    /** The knowledge directory the pipeline evaluates against (loaded once at start, under the non-production rules). Required when enabled. */
    KNOWLEDGE_DIR: z.string().min(1).optional(),
    /**
     * The signers whose signatures count on real knowledge (audit CLIN-01): a JSON object of key id to P-256 SPKI PEM public key, set by the
     * infrastructure, never read from the repository. Under the production rules a real reviewed file needs two of them.
     */
    KNOWLEDGE_SIGNER_KEYS: z.string().min(1).optional(),
    /**
     * The gene modifier lists (spec 045 D2): the medications a signed source lists as strong or moderate inhibitors or inducers of a gene's
     * protein. Its own directory, never a CPIC knowledge directory, always loaded under the production rules. Unset: no list is loaded, and
     * medications that can change a gene's effect are not checked (PN-6).
     */
    GENE_MODIFIERS_DIR: z.string().min(1).optional(),
    /** Stored with every evaluation as the code that produced it. Required when enabled. */
    BUILD_VERSION: z
      .string()
      .regex(/^[A-Za-z0-9._+-]{1,64}$/, 'must be 1 to 64 letters, digits or . _ + -')
      .optional(),
    /** How many reads of report text may run at once in THIS process (not deployment-wide). Over the limit: 503 PIPELINE_BUSY. */
    LAB_REPORT_MAX_CONCURRENT_READS: z.coerce.number().int().min(1).max(16).default(2),
    /**
     * Queued evaluation requests (H4): the routes that admit an evaluation to the queue and read its status. Off unless switched on here, and only with
     * the pipeline. Refused in production (see below). While `disabled` the routes answer 503 EVALUATION_REQUESTS_DISABLED and nothing is queued.
     */
    EVALUATION_REQUESTS: z.enum(['disabled', 'enabled']).default('disabled'),
    /**
     * Spec 012 (plan D4): what the person enabling queued requests beside ISSUER_URL relies on. `capability` states that the evaluation worker is
     * configured for the issuer (EVALUATION_WORKER_ISSUER_URL and its key), so it acts under an issuer capability. The default keeps the refusal.
     */
    EVALUATION_REQUESTS_WORKER_BINDING: z.enum(['none', 'capability']).default('none'),
    /** The one execution profile requests are admitted under, as JSON (the evaluation worker reads the same setting). Required when they are enabled. */
    EVALUATION_EXECUTION_PROFILE: z.string().min(1).optional(),

    /**
     * The ledger watch (docs/ops/ledger-watch.md). The verifier's OWN login (a member of telesphoros_ledger_verifier and of nothing else,
     * never the application's). Required in production and whenever the pipeline is enabled; optional otherwise, and then the watch is off.
     */
    LEDGER_VERIFIER_DATABASE_URL: z.string().min(1).optional(),
    /** How long the checks at start may take in total, across every tenant. Production refuses to start if they do not finish in time. */
    LEDGER_STARTUP_BUDGET_MS: z.coerce.number().int().min(1000).max(300_000).default(20_000),
    /** How often the whole chain is walked again, in hours (jittered by 10%). 0 turns the timer off; the walk after start still runs. */
    LEDGER_FULL_VERIFY_INTERVAL_HOURS: z.coerce.number().int().min(0).max(168).default(24),

    /**
     * Rate limiting (docs/ops/rate-limiting.md). Per PROCESS: two instances each allow the full rate. Production refuses to start with it off.
     * Limits are requests per minute. The per-person limits apply after sign-in, by route class; the address limit applies before.
     */
    /**
     * Where the session issuer answers (DATA-01): `http://session-issuer:8082` in the deployed service, a name the ECS Service Connect proxy resolves. Set,
     * the API asks the issuer for a capability on every request; unset (the default), it asks nobody and behaves as it did before. An unusable value is
     * refused at start-up rather than ignored, because ignoring it would silently turn the issuer off. Terraform sets it only when enable_issuer is on.
     */
    ISSUER_URL: z
      .string()
      .superRefine((value, ctx) => {
        const problem = issuerUrlProblem(value);
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
      })
      .optional(),
    RATE_LIMIT_ENABLED: booleanString.default(true),
    RATE_LIMIT_IP_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).default(300),
    RATE_LIMIT_READ_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).default(120),
    RATE_LIMIT_WRITE_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).default(30),
    RATE_LIMIT_EXPENSIVE_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).default(10),
    /**
     * How many reverse proxies (load balancers) sit in front of this process. 0 uses the connection's own address and IGNORES X-Forwarded-For,
     * so a client cannot invent its way out of the address limit. Too low behind a load balancer puts every client in one bucket; too high lets
     * a client spoof its address. Must be set explicitly in production.
     */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),

    /**
     * The key for the digest of an invited person's e-mail address (64 hex characters = 256 bits). An invitation stores only this keyed digest and a
     * masked hint; the operator command that fulfils it needs the same key. Required in production; development and tests use a fixed key that
     * is not secret.
     */
    INVITATION_DIGEST_KEY: z
      .string()
      .regex(/^[0-9a-f]{64}$/, 'must be 64 lower-case hex characters')
      .optional(),

    /**
     * The master secret for the digests of patient identifiers (64 hex characters = 256 bits). A key per organization is derived from it
     * (HKDF, keyed by the organization's id), so no secret is created per clinic. Required in production; development and tests use a fixed key that is
     * not secret. Raw identifiers are never stored, so replacing this key orphans every stored identifier (docs/design/plans/m2-1b-identifiers-and-patient-link.md).
     */
    IDENTIFIER_DIGEST_KEY: z
      .string()
      .regex(/^[0-9a-f]{64}$/, 'must be 64 lower-case hex characters')
      .optional(),

    /**
     * Patient identity encryption (spec 025, D2). A patient's given name, family name and date of birth are encrypted under a random data key per
     * patient, and the key provider wraps that data key. Two providers:
     *   - KMS (deployed builds): `PATIENT_FIELD_KMS_KEY_ID` names the AWS KMS key (an id, an ARN or an alias). Every wrap and unwrap names the encryption
     *     context {tenant, patient}, so KMS answers only for that pair, and every unwrap is a CloudTrail record. Required in production.
     *   - local (development and tests): `PATIENT_FIELD_LOCAL_KEY`, 64 hex characters, wraps the data keys with AES-256-GCM in this process. Refused in
     *     production, where a key held in the environment would put the wrapping key next to the data. Unset in development, a fixed key that is not
     *     secret is used, like IDENTIFIER_DIGEST_KEY.
     * Setting both is refused: it would be ambiguous which one wraps.
     */
    PATIENT_FIELD_KMS_KEY_ID: z.string().min(1).max(2048).optional(),
    PATIENT_FIELD_LOCAL_KEY: z
      .string()
      .regex(/^[0-9a-f]{64}$/, 'must be 64 lower-case hex characters')
      .optional(),
    /** Where AWS KMS answers, for a local emulator (Moto). A development override; refused in production, as the Cognito overrides are. */
    KMS_ENDPOINT: z.url().optional(),
  })
  .superRefine((env, ctx) => {
    const problem = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });

    if (env.AUTH_VERIFIER === 'hmac' && !env.JWT_SECRET) problem('JWT_SECRET', 'is required when AUTH_VERIFIER=hmac');
    if (env.AUTH_VERIFIER === 'cognito') {
      if (!env.COGNITO_APP_CLIENT_ID) problem('COGNITO_APP_CLIENT_ID', 'is required when AUTH_VERIFIER=cognito');
      if (!env.COGNITO_ISSUER) {
        if (!env.COGNITO_REGION) problem('COGNITO_REGION', 'is required when AUTH_VERIFIER=cognito');
        if (!env.COGNITO_USER_POOL_ID) problem('COGNITO_USER_POOL_ID', 'is required when AUTH_VERIFIER=cognito');
      }
    }
    if (env.STORAGE_DRIVER === 'postgres' && !env.DATABASE_URL) problem('DATABASE_URL', 'is required when STORAGE_DRIVER=postgres');
    for (const key of ['DATABASE_URL', 'LEDGER_VERIFIER_DATABASE_URL'] as const) {
      const names = env[key] ? urlTlsParameterNames(env[key]) : [];
      if (names.length > 0) problem(key, `must not carry TLS parameters (${names.join(', ')}): they can override DATABASE_SSL, which is the only TLS setting`);
    }
    if (env.PATIENT_FIELD_KMS_KEY_ID && env.PATIENT_FIELD_LOCAL_KEY)
      problem('PATIENT_FIELD_LOCAL_KEY', 'and PATIENT_FIELD_KMS_KEY_ID cannot both be set: it would be ambiguous which one wraps the patient keys');
    if (env.OBJECT_STORAGE_DRIVER === 's3' && !env.REPORTS_BUCKET) problem('REPORTS_BUCKET', 'is required when OBJECT_STORAGE_DRIVER=s3');

    // The watch needs the database and its own login; the production and pipeline requirements are checked next to each of those.
    if (env.LEDGER_VERIFIER_DATABASE_URL !== undefined) {
      if (env.STORAGE_DRIVER !== 'postgres') problem('LEDGER_VERIFIER_DATABASE_URL', 'can only be set with STORAGE_DRIVER=postgres (the ledger has no in-memory version)');
      if (env.LEDGER_VERIFIER_DATABASE_URL === env.DATABASE_URL)
        problem('LEDGER_VERIFIER_DATABASE_URL', 'must be the ledger verifier login, not the application login (DATABASE_URL)');
    }

    if (env.LAB_REPORT_PIPELINE === 'enabled') {
      if (!env.LEDGER_VERIFIER_DATABASE_URL)
        problem('LEDGER_VERIFIER_DATABASE_URL', 'is required when LAB_REPORT_PIPELINE=enabled (the record log must be watched while it is written)');
      // The pipeline's records are a database guarantee (no in-memory ledger exists), and its evidence is pinned to object versions.
      if (env.STORAGE_DRIVER !== 'postgres') problem('LAB_REPORT_PIPELINE', 'can only be enabled with STORAGE_DRIVER=postgres (the ledger has no in-memory version)');
      if (!env.KNOWLEDGE_DIR) problem('KNOWLEDGE_DIR', 'is required when LAB_REPORT_PIPELINE=enabled');
      if (!env.BUILD_VERSION) problem('BUILD_VERSION', 'is required when LAB_REPORT_PIPELINE=enabled (it is stored with every evaluation)');
      if (!env.LAB_REPORT_FIXTURES_DIR)
        problem('LAB_REPORT_FIXTURES_DIR', 'is required when LAB_REPORT_PIPELINE=enabled (the directory of recorded PDFs for the test-only text runner)');
      if (env.NODE_ENV === 'production')
        problem('LAB_REPORT_PIPELINE', 'is refused in production: it is a synthetic, non-production integration (test-only text runner and development knowledge)');
    }

    if (env.SYNTHETIC_ASSESSMENT === 'enabled') {
      // Its records are a database guarantee and its evidence is pinned to object versions, as the pipeline's are; and it is not the pipeline, nor a disposable local run.
      if (env.STORAGE_DRIVER !== 'postgres') problem('SYNTHETIC_ASSESSMENT', 'can only be enabled with STORAGE_DRIVER=postgres (the ledger has no in-memory version)');
      if (env.OBJECT_STORAGE_DRIVER !== 's3') problem('SYNTHETIC_ASSESSMENT', 'can only be enabled with OBJECT_STORAGE_DRIVER=s3 (its evidence is pinned to object versions)');
      if (!env.LEDGER_VERIFIER_DATABASE_URL)
        problem('LEDGER_VERIFIER_DATABASE_URL', 'is required when SYNTHETIC_ASSESSMENT=enabled (the record log must be watched while it is written)');
      if (env.ASSESSMENT_KNOWLEDGE === 'signed') {
        // Spec 044 K2: the signed set is loaded under the production rules, so its signers' public keys must be configured.
        if (!env.SIGNED_KNOWLEDGE_DIR) problem('SIGNED_KNOWLEDGE_DIR', 'is required when ASSESSMENT_KNOWLEDGE=signed');
        if (!env.KNOWLEDGE_SIGNER_KEYS) problem('KNOWLEDGE_SIGNER_KEYS', 'is required when ASSESSMENT_KNOWLEDGE=signed (signed knowledge needs two valid signatures)');
      } else {
        if (!env.SYNTHETIC_KNOWLEDGE_DIR) problem('SYNTHETIC_KNOWLEDGE_DIR', 'is required when SYNTHETIC_ASSESSMENT=enabled');
        if (env.SIGNED_KNOWLEDGE_DIR) problem('SIGNED_KNOWLEDGE_DIR', 'can only be set when ASSESSMENT_KNOWLEDGE=signed');
      }
      if (!env.BUILD_VERSION) problem('BUILD_VERSION', 'is required when SYNTHETIC_ASSESSMENT=enabled (it is stored with every evaluation)');
      if (env.LAB_REPORT_PIPELINE === 'enabled') problem('SYNTHETIC_ASSESSMENT', 'cannot be enabled with LAB_REPORT_PIPELINE=enabled: they are two different integrations');
      if (env.LOCAL_STORAGE_RUN_ID) problem('SYNTHETIC_ASSESSMENT', 'cannot be enabled in a disposable local storage run');
    } else {
      if (env.SYNTHETIC_KNOWLEDGE_DIR) problem('SYNTHETIC_KNOWLEDGE_DIR', 'can only be set when SYNTHETIC_ASSESSMENT=enabled');
      if (env.ASSESSMENT_KNOWLEDGE === 'signed') problem('ASSESSMENT_KNOWLEDGE', 'can only be signed when SYNTHETIC_ASSESSMENT=enabled');
      if (env.SIGNED_KNOWLEDGE_DIR) problem('SIGNED_KNOWLEDGE_DIR', 'can only be set when SYNTHETIC_ASSESSMENT=enabled');
    }

    // Spec 053 C4b: Help's model needs its settings, a route the region rule accepts (FR-016), and caps above 0; none of its settings is accepted while it is off.
    // Production waits for the BAA (FR-H8): Terraform accepts the switch only in the synthetic profile.
    if (env.HELP_MODEL === 'enabled') {
      if (!env.HELP_MODEL_ID) problem('HELP_MODEL_ID', 'is required when HELP_MODEL=enabled');
      if (!env.HELP_MODEL_REGION) problem('HELP_MODEL_REGION', 'is required when HELP_MODEL=enabled');
      if (env.HELP_MODEL_TENANT_DAILY_CAP === 0 || env.HELP_MODEL_FLEET_MONTHLY_CAP === 0)
        problem('HELP_MODEL', 'needs HELP_MODEL_TENANT_DAILY_CAP and HELP_MODEL_FLEET_MONTHLY_CAP above 0 (a cap of 0 admits no call)');
      const allowlist = helpModelAllowlist(env.HELP_MODEL_PROFILE_ALLOWLIST);
      if (allowlist === 'INVALID') problem('HELP_MODEL_PROFILE_ALLOWLIST', 'must be the founder’s FR-016 entry as JSON');
      else if (env.HELP_MODEL_ID && env.HELP_MODEL_REGION) {
        const route = bedrockRoute({ modelId: env.HELP_MODEL_ID, region: env.HELP_MODEL_REGION, allowlist });
        if (!route.ok) problem('HELP_MODEL_ID', `is refused by the region and egress rule (FR-016): ${route.reason}`);
      }
    } else {
      for (const name of ['HELP_MODEL_ID', 'HELP_MODEL_REGION', 'HELP_MODEL_PROFILE_ALLOWLIST'] as const) {
        if (env[name]) problem(name, 'can only be set when HELP_MODEL=enabled');
      }
    }

    if (env.GENE_MODIFIERS_DIR) {
      // Spec 045 PN-1: the lists load under the production rules only, which check two signatures against these keys.
      if (!env.KNOWLEDGE_SIGNER_KEYS) problem('GENE_MODIFIERS_DIR', 'needs KNOWLEDGE_SIGNER_KEYS: the lists load under the production rules, which check their signatures');
      // Only the genomic profile reads the lists, and it answers only with one of these on.
      if (env.SYNTHETIC_ASSESSMENT !== 'enabled' && env.LAB_REPORT_PIPELINE !== 'enabled')
        problem('GENE_MODIFIERS_DIR', 'can only be set when SYNTHETIC_ASSESSMENT=enabled or LAB_REPORT_PIPELINE=enabled');
      // Spec 045 D2: never inside the CPIC knowledge, so a list can never be read as a guideline or a guideline as a list.
      for (const [name, directory] of [
        ['KNOWLEDGE_DIR', env.KNOWLEDGE_DIR],
        ['SYNTHETIC_KNOWLEDGE_DIR', env.SYNTHETIC_KNOWLEDGE_DIR],
        ['SIGNED_KNOWLEDGE_DIR', env.SIGNED_KNOWLEDGE_DIR],
      ] as const) {
        if (directory && resolve(directory) === resolve(env.GENE_MODIFIERS_DIR)) problem('GENE_MODIFIERS_DIR', `must be its own directory, not ${name}`);
      }
    }

    // Checked on its own, not only through the pipeline: production refuses the queued path even with the pipeline off.
    if (env.EVALUATION_REQUESTS === 'enabled') {
      if (env.LAB_REPORT_PIPELINE !== 'enabled') problem('EVALUATION_REQUESTS', 'needs LAB_REPORT_PIPELINE=enabled (a request is evaluated by the pipeline)');
      if (!isExecutionProfile(env.EVALUATION_EXECUTION_PROFILE))
        problem('EVALUATION_EXECUTION_PROFILE', 'is required when EVALUATION_REQUESTS=enabled, as an execution profile in JSON');
      if (env.NODE_ENV === 'production') problem('EVALUATION_REQUESTS', 'is refused in production: queued evaluation is part of the synthetic, non-production pipeline');
      // A worker without the issuer settings has no sign-in token and is issued no capability; while the API uses one, a queued request would be answered
      // with less proof than the same request made directly. The API cannot see the worker's settings, so the person enabling this says so (spec 012, D4).
      if (env.ISSUER_URL && env.EVALUATION_REQUESTS_WORKER_BINDING !== 'capability')
        problem(
          'EVALUATION_REQUESTS',
          'is refused while ISSUER_URL is set unless EVALUATION_REQUESTS_WORKER_BINDING=capability: the evaluation worker must act for the requester under an issuer capability',
        );
    }

    if (env.LOCAL_UPLOAD_CLEANUP_GRACE_SECONDS < 86400 && (!env.LOCAL_STORAGE_RUN_ID || env.NODE_ENV === 'production' || env.LAB_REPORT_PIPELINE !== 'disabled'))
      problem('LOCAL_UPLOAD_CLEANUP_GRACE_SECONDS', 'shortened grace requires a disposable local run with processing disabled');

    // Production fails closed: anything that is only fit for development is refused outright.
    if (Boolean(env.TLS_CERT_PEM) !== Boolean(env.TLS_KEY_PEM)) problem('TLS_KEY_PEM', 'must be set together with TLS_CERT_PEM');
    if (env.NODE_ENV === 'production') {
      if (!env.TLS_CERT_PEM || !env.TLS_KEY_PEM) problem('TLS_CERT_PEM', 'and TLS_KEY_PEM are required in production: the load balancer reaches the API over TLS');
      if (env.AUTH_VERIFIER !== 'cognito') problem('AUTH_VERIFIER', 'must be cognito in production (the shared-secret verifier is for development and tests)');
      if (env.COGNITO_ISSUER || env.COGNITO_JWKS_URI) problem('COGNITO_ISSUER', 'and COGNITO_JWKS_URI are development-only overrides and are refused in production');
      if (env.STORAGE_DRIVER !== 'postgres') problem('STORAGE_DRIVER', 'must be postgres in production (the in-memory store loses data)');
      if (env.OBJECT_STORAGE_DRIVER !== 's3') problem('OBJECT_STORAGE_DRIVER', 'must be s3 in production');
      if (env.DATABASE_SSL !== 'require') problem('DATABASE_SSL', 'must be require in production');
      if (!env.INVITATION_DIGEST_KEY) problem('INVITATION_DIGEST_KEY', 'is required in production (invitations store only a keyed digest of the address)');
      if (!env.IDENTIFIER_DIGEST_KEY) problem('IDENTIFIER_DIGEST_KEY', 'is required in production (patient identifiers are stored only as keyed digests)');
      if (!env.PATIENT_FIELD_KMS_KEY_ID) problem('PATIENT_FIELD_KMS_KEY_ID', 'is required in production (patient identity is encrypted under a data key that AWS KMS wraps)');
      if (env.PATIENT_FIELD_LOCAL_KEY)
        problem('PATIENT_FIELD_LOCAL_KEY', 'is refused in production: the local key provider is for development and tests, and the patient keys are wrapped by AWS KMS');
      if (env.KMS_ENDPOINT) problem('KMS_ENDPOINT', 'is a development-only override and is refused in production');
      if (!env.LEDGER_VERIFIER_DATABASE_URL)
        problem('LEDGER_VERIFIER_DATABASE_URL', 'is required in production (the record log is verified at start and re-verified while running)');
      if (!env.RATE_LIMIT_ENABLED) problem('RATE_LIMIT_ENABLED', 'must be true in production');
      if (env.TRUST_PROXY_HOPS === undefined)
        problem(
          'TRUST_PROXY_HOPS',
          'must be set explicitly in production (0 if nothing sits in front, 1 behind one load balancer): a wrong value defeats or poisons the address limit',
        );
      if (env.CORS_ALLOWED_ORIGINS.some((origin) => !origin.startsWith('https://'))) problem('CORS_ALLOWED_ORIGINS', 'must all be https:// origins in production');
    }
  });

export type Env = z.infer<typeof envSchema>;

/** The FR-016 allowlist entry from its setting: null when unset, 'INVALID' when it is not JSON. The region rule checks its content. */
export function helpModelAllowlist(value: string | undefined): ProfileAllowlistEntry | null | 'INVALID' {
  if (value === undefined) return null;
  try {
    return JSON.parse(value) as ProfileAllowlistEntry;
  } catch {
    return 'INVALID';
  }
}

/**
 * Validates configuration at startup so a bad deployment fails immediately and loudly.
 * Error text lists variable NAMES and rules only, never the values (they may be secrets).
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration: ${problems.join('; ')}`);
  }
  return parsed.data;
}
