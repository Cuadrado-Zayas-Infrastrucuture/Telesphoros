import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { defineConfig } from '@playwright/test';

// One config for every browser profile (audit L2). The profile is selected with PLAYWRIGHT_PROFILE; --project still selects the tests inside a
// profile (mobile-375 / desktop-1280 / version-pin), exactly as before. The server set cannot be a project: Playwright 1.65 has no per-project
// webServer (TestProject carries no webServer; it is TestConfig-only), so each profile gets its own webServer here instead of its own file.
// Profiles: foundation (default), decisions, local, owned-local, storage, medication-fence, operations, product-demo.
const PROFILES = ['foundation', 'decisions', 'local', 'owned-local', 'storage', 'medication-fence', 'operations', 'product-demo'] as const;
type Profile = (typeof PROFILES)[number];
const profile = (process.env.PLAYWRIGHT_PROFILE ?? 'foundation') as Profile;
if (!(PROFILES as readonly string[]).includes(profile)) {
  throw new Error(`Unknown PLAYWRIGHT_PROFILE ${JSON.stringify(profile)}: expected one of ${PROFILES.join(', ')}.`);
}

// The cloud image ships Chromium at a fixed path; locally Playwright finds its own browser.
const executablePath = process.env.CHROMIUM_PATH ?? (process.env.CI ? undefined : '/opt/pw-browsers/chromium');

const APP = 'http://127.0.0.1:4173';
const IDP = 'http://127.0.0.1:4010';
const API = 'http://127.0.0.1:3010';
const ISSUER_PORT = '3012';

type Server = { command: string; url: string; reuseExistingServer: boolean; timeout: number; env?: Record<string, string> };

// Mobile first: 375px is the design baseline, desktop is the check that it still scales up.
const viewportProjects = [
  { name: 'mobile-375', use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
  { name: 'desktop-1280', use: { viewport: { width: 1280, height: 800 } } },
];

const foundationUse = {
  baseURL: APP,
  launchOptions: { executablePath },
  // On CI, keep evidence of a failure (the workflow uploads test-results for 7 days). Nothing is kept when tests pass.
  trace: process.env.CI ? ('retain-on-failure' as const) : ('off' as const),
  screenshot: process.env.CI ? ('only-on-failure' as const) : ('off' as const),
};

// The whole stack, for real: a fake identity provider (TEST ONLY), the built API verifying real RS256 tokens
// against its key set, and the production-built frontend. Tokens are minted by the identity provider's own flow.
function foundationServers(): Server[] {
  return [
    {
      command: `node ../../packages/fake-idp/dist/cli.js --port 4010 --client-id e2e-client --redirect-uri ${APP}/auth/callback --logout-uri ${APP}/signed-out`,
      url: `${IDP}/.well-known/openid-configuration`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'node scripts/upload-storage-fixture.mjs',
      url: 'http://127.0.0.1:5557/synthetic-product-upload',
      reuseExistingServer: false,
      timeout: 45_000,
    },
    {
      command: 'node ../backend/dist/main.js',
      url: `${API}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        PORT: '3010',
        NODE_ENV: 'development',
        LOG_LEVEL: 'warn',
        // Shared fake personas run many uploads at once; quota refusals have an explicit browser control.
        RATE_LIMIT_ENABLED: 'false',
        MEDICATION_WRITES: 'enabled', // Synthetic acceptance explicitly opens capture; deployed default stays fenced.
        AUTH_VERIFIER: 'cognito',
        COGNITO_APP_CLIENT_ID: 'e2e-client',
        COGNITO_ISSUER: IDP,
        COGNITO_JWKS_URI: `${IDP}/.well-known/jwks.json`,
        CORS_ALLOWED_ORIGINS: APP,
        STORAGE_DRIVER: process.env.E2E_DATABASE_URL ? 'postgres' : 'memory',
        ...(process.env.E2E_DATABASE_URL ? { DATABASE_URL: process.env.E2E_DATABASE_URL, DATABASE_SSL: 'disable' } : {}),
        OBJECT_STORAGE_DRIVER: 's3',
        S3_ENDPOINT: 'http://127.0.0.1:5557',
        S3_FORCE_PATH_STYLE: 'true',
        REPORTS_BUCKET: 'synthetic-product-upload',
        AWS_REGION: 'us-east-1',
        AWS_ACCESS_KEY_ID: 'synthetic',
        AWS_SECRET_ACCESS_KEY: 'synthetic',
        AWS_EC2_METADATA_DISABLED: 'true',
      },
    },
    {
      command: 'pnpm exec vite preview --outDir dist-e2e --host 127.0.0.1 --port 4173 --strictPort',
      url: APP,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ];
}

// Local review routes intentionally never ship in a production build. Test them in Vite development mode,
// with the same real fake-IdP login and backend /me checks as the foundation suite.
function localServers(): Server[] {
  const servers = foundationServers();
  return [
    ...servers.slice(0, -1),
    {
      command: 'pnpm exec vite --mode e2e --host 127.0.0.1 --port 4173 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ];
}

// L2 acceptance uses an explicitly supplied disposable, migrated application-role database.
// This is browser-test configuration, not the L3 operational setup/teardown runner.
function storageRunId(): string {
  if (!process.env.E2E_DATABASE_URL) throw new Error('L2 browser acceptance requires E2E_DATABASE_URL.');
  const db = new URL(process.env.E2E_DATABASE_URL);
  if (db.hostname !== '127.0.0.1' || !/^\/(test_|synthetic_storage_)[a-z0-9_]+$/.test(db.pathname) || db.username === 'postgres') {
    throw new Error('L2 requires a disposable loopback application-role database.');
  }
  const issuer = process.env.E2E_ISSUER_DATABASE_URL ? new URL(process.env.E2E_ISSUER_DATABASE_URL) : undefined;
  if (!issuer || issuer.host !== db.host || issuer.pathname !== db.pathname || issuer.username === db.username || issuer.username === 'postgres') {
    throw new Error("L2 requires E2E_ISSUER_DATABASE_URL: the session issuer's own login on the same database (scripts/e2e-storage/provision.sh writes both).");
  }
  const runId = process.env.L2_BROWSER_RUN_ID ?? randomUUID();
  process.env.L2_BROWSER_RUN_ID = runId;
  return runId;
}

function storageServers(): Server[] {
  const runId = storageRunId();
  process.env.E2E_ISSUER_URL = `http://127.0.0.1:${ISSUER_PORT}`; // for a spec that writes its own fixture row through the repositories
  const servers = foundationServers().map((server, index) =>
    index === 1
      ? { ...server, url: `http://127.0.0.1:5557/synthetic-storage-${runId}`, env: { L2_BROWSER_RUN_ID: runId } }
      : index === 2
        ? {
            ...server,
            env: {
              ...server.env,
              LOCAL_STORAGE_RUN_ID: runId,
              ISSUER_URL: `http://127.0.0.1:${ISSUER_PORT}`,
              LAB_REPORT_PIPELINE: 'disabled',
              PATIENT_FIELD_LOCAL_KEY: 'ab'.repeat(32),
              REPORTS_BUCKET: `synthetic-storage-${runId}`,
            },
          }
        : index === 3
          ? { ...server, command: 'pnpm exec vite preview --outDir dist-storage-e2e --host 127.0.0.1 --port 4173 --strictPort' }
          : server,
  );
  // The session issuer (DATA-01), as deployed: its own process and login. Last, because the profiles address the servers above by position.
  const issuer: Server = {
    command: 'node ../../scripts/local-review/issuer.cjs',
    url: `http://127.0.0.1:${ISSUER_PORT}/livez`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      NODE_ENV: 'development',
      PORT: ISSUER_PORT,
      DATABASE_URL: process.env.E2E_ISSUER_DATABASE_URL!,
      COGNITO_APP_CLIENT_ID: 'e2e-client',
      COGNITO_ISSUER: IDP,
      COGNITO_JWKS_URI: `${IDP}/.well-known/jwks.json`,
    },
  };
  return [...servers, issuer];
}

// The single-file suites (decisions, local, medication-fence) now live in e2e/; the foundation profile must not pick them up — each needs its own
// profile's servers (decisions fixtures, the Vite dev server, a fenced backend) and would fail or mislead under the foundation stack.
const singleFileSuites = ['**/patient-decisions.spec.ts', '**/local-foundation.spec.ts', '**/local-report-workspace.spec.ts', '**/medication-fence.spec.ts'];

const quietUse = { ...foundationUse, trace: 'off' as const, screenshot: 'off' as const };

if (profile === 'operations') {
  // External services are accepted only through L3's independently checked ownership receipt. Runs at config load so a run against an
  // unowned stack fails before any browser starts.
  const require = createRequire(import.meta.url);
  const ownership = require('../../scripts/local-storage/ownership.cjs');
  const run = ownership.load(process.env.L3_RUN_ID);
  if (run.phase !== 'ready') throw new Error('Owned L3 stack is not ready.');
  process.env.L2_BROWSER_RUN_ID = run.id;
}

export default defineConfig(
  profile === 'decisions'
    ? {
        // Launched only by patient-decisions-browser.e2e-spec.ts, which owns the real API/DB/identity fixtures.
        testDir: './e2e',
        testMatch: '**/patient-decisions.spec.ts',
        outputDir: './test-results-decisions',
        workers: 1,
        reporter: [['list']],
        use: quietUse,
        projects: viewportProjects,
        webServer: {
          command: 'vite build --mode e2e --outDir dist-decision-e2e && vite preview --outDir dist-decision-e2e --host 127.0.0.1 --port 4173 --strictPort',
          url: 'http://127.0.0.1:4173',
          reuseExistingServer: false,
          timeout: 60_000,
        },
      }
    : profile === 'local'
      ? {
          testDir: './e2e',
          testMatch: '**/local-foundation.spec.ts',
          outputDir: './test-results',
          workers: 1,
          reporter: [['list']],
          use: foundationUse,
          projects: viewportProjects,
          webServer: localServers(),
        }
      : profile === 'owned-local'
        ? {
            // Exercise report/chat navigation without enabling owned storage in the default local profile.
            // Authentication and the in-memory API remain real; no database or cloud resources are used.
            testDir: './e2e',
            testMatch: '**/local-report-workspace.spec.ts',
            outputDir: './test-results',
            workers: 1,
            reporter: [['list']],
            use: foundationUse,
            projects: viewportProjects,
            webServer: localServers().map((server, index, servers) =>
              index === servers.length - 1
                ? { ...server, env: { ...server.env, VITE_LOCAL_STORAGE_INTAKE: 'true', VITE_REPORT_STORAGE_ORIGINS: 'http://127.0.0.1:5557' } }
                : server,
            ),
          }
        : profile === 'storage'
          ? {
              testDir: './storage-e2e',
              outputDir: './test-results',
              workers: 1,
              reporter: [['list']],
              use: quietUse,
              projects: [
                ...viewportProjects.map((project) => ({ ...project, testIgnore: '**/version-pin.spec.ts' })),
                {
                  name: 'version-pin',
                  dependencies: viewportProjects.map((project) => project.name),
                  testMatch: '**/version-pin.spec.ts',
                  use: { viewport: { width: 1280, height: 800 } },
                },
              ],
              webServer: storageServers(),
            }
          : profile === 'medication-fence'
            ? {
                testDir: './e2e',
                testMatch: '**/medication-fence.spec.ts',
                outputDir: './test-results',
                workers: 1,
                reporter: [['list']],
                use: quietUse,
                projects: viewportProjects,
                webServer: storageServers().map((server, index) => (index === 2 ? { ...server, env: { ...server.env, MEDICATION_WRITES: 'disabled' } } : server)),
              }
            : profile === 'operations'
              ? {
                  testDir: './storage-e2e',
                  outputDir: './test-results',
                  workers: 1,
                  reporter: [['list']],
                  use: quietUse,
                  projects: viewportProjects.map((project) => ({ ...project, testIgnore: '**/version-pin.spec.ts' })),
                  webServer: undefined,
                }
              : profile === 'product-demo'
                ? {
                    // Runs only against an already-started, owned synthetic demo at the fixed loopback URL.
                    // It does not start, reuse, stop or alter any service or clinical engine.
                    testDir: './product-demo-e2e',
                    outputDir: './test-results',
                    workers: 1,
                    reporter: [['list']],
                    use: quietUse,
                    projects: viewportProjects,
                    webServer: undefined,
                  }
                : {
                    testDir: './e2e',
                    testIgnore: singleFileSuites,
                    outputDir: './test-results',
                    // One worker, stated rather than left to the runner's CPU count (the default is half the cores). The tests share a few synthetic people, and the
                    // API refuses a token issued in the same second as that person's sign-out (`issuedAt <= tokensValidAfter`), so a sign-out in one worker makes a
                    // sign-in as the same person in another worker fail with "Sign-in did not complete". Two workers on a 4-core runner did exactly that.
                    workers: 1,
                    reporter: [['list']],
                    use: foundationUse,
                    projects: viewportProjects,
                    webServer: foundationServers(),
                  },
);
