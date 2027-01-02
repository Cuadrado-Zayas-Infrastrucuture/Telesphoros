// `pnpm demo:session`: the local, synthetic stack for a usability session (docs/design/clinical-workspace-usability-protocol.md). See README.md.
// Everything it makes, the database included, lives in one new directory under the system's temporary directory, and is removed on stop.
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { reportsCorsRule } = require('../local-storage/cors.cjs');
const { motoVersion } = require('../local-storage/runtime.cjs');
const { PEOPLE, NOT_SEEDED } = require('./data.cjs');

const root = path.resolve(__dirname, '../..');
const fromBackend = createRequire(path.join(root, 'apps/backend/package.json'));
const VITE = path.join(root, 'apps/frontend/node_modules/vite/bin/vite.js');
const DATABASE = 'synthetic_session';
const BUCKET = 'telesphoros-session';
const REGION = 'us-east-2';

/** A refusal the person running this can act on. Its message is written here, so it is safe to print; any other error is printed by code or name only. */
class Refusal extends Error {}

function port(name, fallback) {
  const value = process.env[name] || fallback;
  if (!/^[1-9][0-9]{3,4}$/.test(value) || Number(value) > 65535) throw new Refusal(`${name} must be a port from 1000 to 65535.`);
  return value;
}

function portsFromEnvironment() {
  const ports = {
    web: port('SESSION_WEB_PORT', '4173'), idp: port('SESSION_IDP_PORT', '4010'), api: port('SESSION_API_PORT', '3010'),
    issuer: port('SESSION_ISSUER_PORT', '3013'), moto: port('SESSION_MOTO_PORT', '5558'), pg: port('SESSION_PG_PORT', '54483'),
  };
  if (new Set(Object.values(ports)).size !== Object.keys(ports).length) throw new Refusal('Two services were given the same port.');
  return ports;
}

/** Real signers' keys, real knowledge and production never meet this launcher, so finding one of their settings stops it. */
function refuseRealSettings(env) {
  for (const name of ['KNOWLEDGE_SIGNER_KEYS', 'SIGNED_KNOWLEDGE_DIR']) {
    if (env[name] !== undefined) throw new Refusal(`${name} is set. A session makes its own throwaway keys and never uses real ones: unset it and start again.`);
  }
  if (env.NODE_ENV === 'production') throw new Refusal('NODE_ENV is production. This stack is for a local, synthetic session only.');
}

/** PostgreSQL 16 and the pinned Moto, from LOCAL_PG_BIN and MOTO_SERVER as `pnpm demo:storage` takes them, or else from PATH. */
function tools(env) {
  const onPath = name => (env.PATH || '').split(path.delimiter).map(dir => path.join(dir, name)).find(file => fs.existsSync(file));
  const postgres = env.LOCAL_PG_BIN ? path.join(env.LOCAL_PG_BIN, 'postgres') : onPath('postgres');
  if (!postgres || !fs.existsSync(postgres)) throw new Refusal('PostgreSQL 16 was not found. Set LOCAL_PG_BIN to the directory that holds its programs.');
  if (!/\b16\./.test(execFileSync(postgres, ['--version'], { encoding: 'utf8' }))) throw new Refusal('PostgreSQL 16 is required. Set LOCAL_PG_BIN to the directory that holds its programs.');
  const moto = env.MOTO_SERVER || onPath('moto_server');
  if (!moto || !fs.existsSync(moto)) throw new Refusal('moto_server was not found. Install it as docs/start-here.md says and set MOTO_SERVER to its path.');
  const motoDir = path.dirname(fs.realpathSync(moto));
  const python = ['python', 'python3'].map(name => path.join(motoDir, name)).find(file => fs.existsSync(file));
  if (!python) throw new Refusal('Python was not found beside moto_server. Install .github/ci/requirements.in again.');
  const installed = execFileSync(python, ['-c', 'import importlib.metadata; print(importlib.metadata.version("moto"))'], { encoding: 'utf8' }).trim();
  if (installed !== motoVersion()) throw new Refusal(`Moto ${motoVersion()} is required and ${installed} is installed. Install .github/ci/requirements.in again.`);
  if (process.versions.node.split('.')[0] !== '22') throw new Refusal('Node 22 is required.');
  for (const built of ['apps/backend/dist/app.module.js', 'packages/fake-idp/dist/cli.js']) {
    if (!fs.existsSync(path.join(root, built))) throw new Refusal('The backend is not built. Start with `pnpm demo:session`, which builds it.');
  }
  return { postgres, initdb: path.join(path.dirname(postgres), 'initdb'), moto };
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const isFree = number => new Promise(resolve => {
  const probe = net.createServer();
  probe.once('error', () => resolve(false));
  probe.listen(Number(number), '127.0.0.1', () => probe.close(() => resolve(true)));
});

async function main() {
  refuseRealSettings(process.env);
  const ports = portsFromEnvironment();
  const { postgres, initdb, moto } = tools(process.env);
  for (const [name, number] of Object.entries(ports)) {
    if (!(await isFree(number))) throw new Refusal(`Port ${number} (${name}) is in use. Stop what uses it, or set SESSION_${name.toUpperCase()}_PORT.`);
  }

  const run = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'telesphoros-session-'));
  const at = name => path.join(run, name);
  const url = name => `http://127.0.0.1:${ports[name]}`;
  const databaseUrl = (role, database = DATABASE) => `postgresql://${role}@127.0.0.1:${ports.pg}/${database}`;
  const children = [];
  let stopping = null;

  const killGroup = (child, signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      child.kill(signal);
    }
  };
  // Stops every service, newest first and the database last, then removes the run's directory. Safe to call twice.
  function stop(code) {
    stopping ??= (async () => {
      const forced = [];
      for (const { name, child, gone } of [...children].reverse()) {
        if (child.exitCode !== null || child.signalCode !== null) continue;
        killGroup(child, name === 'postgres' ? 'SIGINT' : 'SIGTERM');
        if ((await Promise.race([gone, new Promise(resolve => setTimeout(resolve, 15_000, 'late').unref())])) === 'late') {
          forced.push(name);
          killGroup(child, 'SIGKILL');
          await gone;
        }
      }
      fs.rmSync(run, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      if (forced.length > 0) console.error(`Did not stop when asked and was killed: ${forced.join(', ')}.`);
      console.log('Session stopped. Its database, files and keys are gone.');
      process.exitCode = code || (forced.length > 0 ? 1 : 0);
    })();
    return stopping;
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => void stop(0));
  // If this process ends any other way, nothing may outlive it.
  process.on('exit', () => {
    for (const { child } of children) if (child.exitCode === null && child.signalCode === null) killGroup(child, 'SIGKILL');
    fs.rmSync(run, { recursive: true, force: true });
  });

  // No child inherits this shell's environment: each is given only what is named here, so no cloud credential or database setting reaches one.
  const base = { PATH: process.env.PATH, HOME: run, TMPDIR: run, LC_ALL: 'C' };
  /** Starts a program in its own process group, so Ctrl+C reaches only this launcher, which then stops the others in order. */
  function start(name, executable, args, env = {}, cwd = run) {
    if (stopping) throw new Refusal('Stopped while starting.');
    const log = fs.openSync(at(`${name}.log`), 'a', 0o600);
    const child = spawn(executable, args, { cwd, env: { ...base, ...env }, stdio: ['ignore', log, log], detached: true });
    fs.closeSync(log);
    const gone = new Promise(resolve => {
      child.once('exit', (code, signal) => resolve(code ?? signal));
      child.once('error', () => resolve('not started'));
    });
    children.push({ name, child, gone });
    return { name, gone };
  }
  const lastLines = name => fs.readFileSync(at(`${name}.log`), 'utf8').trim().split('\n').slice(-15).join('\n');
  async function finished({ name, gone }) {
    const code = await gone;
    if (code !== 0 && !stopping) throw new Refusal(`${name} failed (${code}):\n${lastLines(name)}`);
  }
  /** Waits until a service answers. A service that ends, now or later, ends the session: a half-running stack would mislead a participant. */
  async function answering(service, probe) {
    service.gone.then(async code => {
      if (stopping) return;
      console.error(`${service.name} ended (${code}):\n${lastLines(service.name)}`);
      await stop(1);
    });
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (stopping) throw new Refusal('Stopped while starting.');
      if (await probe().catch(() => false)) return;
      await delay(100);
    }
    throw new Refusal(`${service.name} did not answer within a minute:\n${lastLines(service.name)}`);
  }
  const ok = address => async () => (await fetch(address, { signal: AbortSignal.timeout(1000) })).ok;

  try {
    console.log('Building the screens and starting a synthetic session. This takes about a minute.');
    // Built as staging's is (scripts/staging/publish-frontend.sh --with-synthetic-assessment), with this run's loopback addresses. The settings that
    // script refuses are switched off by name here, so a developer's own .env.local cannot turn one on.
    const site = at('site');
    const build = start('frontend-build', process.execPath, [VITE, 'build', '--mode', 'e2e', '--outDir', site, '--emptyOutDir'], {
      VITE_OIDC_AUTHORITY: url('idp'), VITE_OIDC_CLIENT_ID: 'e2e-client', VITE_COGNITO_DOMAIN: url('idp'), VITE_API_BASE_URL: url('api'),
      VITE_SYNTHETIC_ASSESSMENT: 'true', VITE_REPORT_STORAGE_ORIGINS: url('moto'),
      VITE_LOCAL_STORAGE_INTAKE: 'false', VITE_SYNTHETIC_PGX_DEMO: 'false', VITE_LANGUAGE_PREVIEW: 'false',
    }, path.join(root, 'apps/frontend'));
    const built = finished(build);
    built.catch(() => {}); // reported where it is awaited, below

    // The run's own cluster, on loopback TCP only. Trust authentication: it holds synthetic data, for the length of one session.
    await finished(start('initdb', initdb, ['-D', at('postgres'), '-U', 'session_owner', '--encoding=UTF8', '--locale=C', '--auth=trust']));
    const { Client } = fromBackend('pg');
    const asOwner = async (database, work) => {
      const client = new Client({ connectionString: databaseUrl('session_owner', database), connectionTimeoutMillis: 1000 });
      try {
        await client.connect();
        return await work(client);
      } finally {
        await client.end().catch(() => {}); // intentional: a server that is still starting has already closed it
      }
    };
    await answering(start('postgres', postgres, ['-D', at('postgres'), '-h', '127.0.0.1', '-p', ports.pg, '-c', 'unix_socket_directories=']), () =>
      asOwner('postgres', async client => (await client.query('SELECT 1')).rowCount === 1));
    await asOwner('postgres', client => client.query(`CREATE DATABASE ${DATABASE}`));
    await asOwner(DATABASE, async client => {
      await fromBackend('./dist/db/migrator').migrateUp(client);
      for (const [login, role] of [['session_app', 'telesphoros_app'], ['session_issuer', 'telesphoros_issuer'], ['session_verifier', 'telesphoros_ledger_verifier']]) {
        await client.query(`CREATE ROLE ${login} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE ${role}`);
      }
      // The clinic and its members, as an operator registers them when deployed: no route creates them. Everything else is seeded through the API.
      await require('../local-review/seed.cjs').seedPersonas(client);
    });

    const storage = { AWS_ACCESS_KEY_ID: 'synthetic-session', AWS_SECRET_ACCESS_KEY: 'synthetic-session', AWS_EC2_METADATA_DISABLED: 'true' };
    await answering(start('moto', moto, ['-H', '127.0.0.1', '-p', ports.moto], { ...storage, MOTO_DISABLE_GLOBAL_CORS: 'true' }), ok(`${url('moto')}/moto-api/`));
    const { S3Client, CreateBucketCommand, PutBucketVersioningCommand, PutBucketCorsCommand } = fromBackend('@aws-sdk/client-s3');
    const s3 = new S3Client({ region: REGION, endpoint: url('moto'), forcePathStyle: true, credentials: { accessKeyId: 'synthetic-session', secretAccessKey: 'synthetic-session' } });
    await s3.send(new CreateBucketCommand({ Bucket: BUCKET, CreateBucketConfiguration: { LocationConstraint: REGION } }));
    await s3.send(new PutBucketVersioningCommand({ Bucket: BUCKET, VersioningConfiguration: { Status: 'Enabled' } }));
    await s3.send(new PutBucketCorsCommand({ Bucket: BUCKET, CORSConfiguration: { CORSRules: [reportsCorsRule(url('web'))] } }));
    s3.destroy();

    const app = url('web');
    const idp = url('idp');
    await answering(start('identity', process.execPath, [path.join(root, 'packages/fake-idp/dist/cli.js'), '--port', ports.idp, '--client-id', 'e2e-client', '--redirect-uri', `${app}/auth/callback`, '--logout-uri', `${app}/signed-out`]),
      ok(`${idp}/.well-known/openid-configuration`));
    const identity = { NODE_ENV: 'development', COGNITO_APP_CLIENT_ID: 'e2e-client', COGNITO_ISSUER: idp, COGNITO_JWKS_URI: `${idp}/.well-known/jwks.json` };
    await answering(start('issuer', process.execPath, [path.join(root, 'scripts/local-review/issuer.cjs')], { ...identity, PORT: ports.issuer, DATABASE_URL: databaseUrl('session_issuer') }),
      ok(`${url('issuer')}/livez`));
    const signerKeys = require('./gene-modifiers.cjs').writeSignedCopy(at('gene-modifiers'));
    await answering(start('api', process.execPath, [path.join(__dirname, 'api.cjs')], {
      ...identity, ...storage, PORT: ports.api, LOG_LEVEL: 'warn', AUTH_VERIFIER: 'cognito', CORS_ALLOWED_ORIGINS: app, ISSUER_URL: url('issuer'),
      STORAGE_DRIVER: 'postgres', DATABASE_URL: databaseUrl('session_app'), LEDGER_VERIFIER_DATABASE_URL: databaseUrl('session_verifier'),
      OBJECT_STORAGE_DRIVER: 's3', S3_ENDPOINT: url('moto'), S3_FORCE_PATH_STYLE: 'true', AWS_REGION: REGION, REPORTS_BUCKET: BUCKET,
      SYNTHETIC_ASSESSMENT: 'enabled', SYNTHETIC_KNOWLEDGE_DIR: path.join(root, 'data/fixtures/knowledge/synthetic-structured'), BUILD_VERSION: 'local-session-1',
      MEDICATION_WRITES: 'enabled', FOLLOWUP_WRITES: 'enabled', TREATMENT_EPISODE_WRITES: 'enabled', GENE_MODIFIERS_DIR: at('gene-modifiers'), KNOWLEDGE_SIGNER_KEYS: signerKeys,
      RATE_LIMIT_ENABLED: 'false', // the seed makes a few hundred calls in seconds
    }), ok(`${url('api')}/api/v1/health`));
    await require('./seed.cjs').seedSession({ api: url('api'), idp, app });
    await built;
    await answering(start('web', process.execPath, [VITE, 'preview', '--outDir', site, '--host', '127.0.0.1', '--port', ports.web, '--strictPort'], {}, path.join(root, 'apps/frontend')), ok(app));

    for (const gap of NOT_SEEDED) console.log(`Not in this build: ${gap}`);
    console.log(`Session ready: ${app} (sign in as ${PEOPLE.participant}; Ctrl+C stops it and deletes everything; files in ${run})`);
  } catch (error) {
    if (!stopping) console.error(`The session did not start: ${describe(error)}`);
    await stop(1);
  }
}

/** The seed's refusals and this file's name no address and no value; anything else (a database error, say) is reduced to its code or name. */
const describe = error => (error instanceof Refusal || /^(?:GET|POST|PUT) \/|^Sign-in as/.test(error.message) ? error.message : `${error.code || error.name}`);

if (require.main === module) {
  main().catch(error => {
    console.error(`The session did not start: ${describe(error)}`);
    process.exitCode = 1;
  });
}
