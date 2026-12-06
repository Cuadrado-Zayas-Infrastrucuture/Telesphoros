import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

/**
 * Post-quantum key exchange on the application's outbound TLS (docs/design/plans/post-quantum-readiness.md, slice A). A local server that accepts ONLY
 * the hybrid group X25519MLKEM768 stands in for an AWS endpoint that offers it. Node's default client settings, which every outbound client here uses
 * (the AWS SDK, pg), must connect to it, and so must the application's own KMS client, which carries the plaintext per-patient data keys. Defect
 * injection: the same client limited to classical groups is refused. Control: that limited client connects to a server with Node's defaults, so only
 * the missing group refused it. The certificates are throwaway and synthetic; nothing here reaches AWS.
 */
jest.setTimeout(60_000);

const ML_KEM_ONLY = 'X25519MLKEM768';
const CLASSICAL_ONLY = 'X25519:P-256';
const KEY_ID = 'arn:aws:kms:us-east-2:000000000000:key/00000000-0000-4000-8000-000000000000';
const run = promisify(execFile);
const PROVIDER_MODULE = pathToFileURL(join(__dirname, '../src/patient-demographics/field-key-provider.ts')).href;

// The application's own provider, built from the same settings production passes, in a CHILD process: the trusted authorities (NODE_EXTRA_CA_CERTS)
// are fixed when a process starts. The provider's source is TypeScript with constructor parameter properties, hence --experimental-transform-types.
const CHILD = `
const { createFieldKeyProvider } = await import(process.env.PROVIDER_MODULE);
const out = (o) => console.log('RESULT ' + JSON.stringify(o));
try {
  const provider = createFieldKeyProvider({ NODE_ENV: 'production', PATIENT_FIELD_KMS_KEY_ID: process.env.KEY_ID, AWS_REGION: 'us-east-2', KMS_ENDPOINT: process.env.KMS_URL });
  const key = await provider.generateDataKey({ tenant: 'synthetic-tenant', patient: 'synthetic-patient' });
  out({ ok: true, provider: provider.id, bytes: key.plaintext.length });
} catch (e) {
  out({ ok: false, name: e.name ?? null, reason: e.reason ?? null, message: String(e.message) });
}
`;

let dir: string;
let key: string;
let cert: string;
let ca: string;
const servers: tls.Server[] = [];

function openssl(...args: string[]) {
  execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
}

interface Listening {
  port: number;
  /** Handshakes the server refused, with OpenSSL's reason. */
  refused: string[];
}

function listen(server: tls.Server): Promise<Listening> {
  const refused: string[] = [];
  server.on('tlsClientError', (error) => refused.push(error.message));
  servers.push(server);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as AddressInfo).port, refused })));
}

/** A TLS server that writes one line and closes. `groups` limits the key exchange it accepts; without it, Node's defaults. */
function startTlsServer(groups?: string): Promise<Listening> {
  return listen(tls.createServer({ key, cert, minVersion: 'TLSv1.3', ...(groups ? { ecdhCurve: groups } : {}) }, (socket) => socket.end('ok\n')));
}

type Handshake = { ok: true; protocol: string | null; reply: string } | { ok: false; message: string };

/** Node's TLS client, trusting the throwaway authority. `groups` limits what it offers; without it, Node's defaults (what the application uses). */
function handshake(port: number, groups?: string): Promise<Handshake> {
  return new Promise((resolve) => {
    let protocol: string | null = null;
    let reply = '';
    const socket = tls.connect({ host: '127.0.0.1', port, ca, ...(groups ? { ecdhCurve: groups } : {}) }, () => {
      protocol = socket.getProtocol();
    });
    socket.setEncoding('utf8');
    socket.setTimeout(10_000, () => socket.destroy(new Error('the handshake timed out')));
    socket.on('data', (chunk: string) => {
      reply += chunk;
    });
    socket.on('end', () => resolve({ ok: true, protocol, reply }));
    socket.on('error', (error) => resolve({ ok: false, message: error.message }));
  });
}

interface KmsCall {
  target: string | undefined;
  protocol: string | null;
}

let mlKemOnly: Listening;
let nodeDefaults: Listening;
let kms: Listening & { calls: KmsCall[] };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pq-tls-'));
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=telesphoros-test-authority');
  writeFileSync(join(dir, 'server.ext'), 'subjectAltName=IP:127.0.0.1\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n');
  openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'server.key', '-out', 'server.csr', '-subj', '/CN=synthetic-endpoint');
  openssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'server.pem', '-days', '2', '-extfile', 'server.ext');
  [key, cert, ca] = ['server.key', 'server.pem', 'ca.pem'].map((name) => readFileSync(join(dir, name), 'utf8'));

  try {
    mlKemOnly = await startTlsServer(ML_KEM_ONLY);
  } catch (error) {
    throw new Error(`this Node (${process.version}, OpenSSL ${process.versions.openssl}) cannot offer ${ML_KEM_ONLY}: ${(error as Error).message}`, { cause: error });
  }
  nodeDefaults = await startTlsServer();

  const calls: KmsCall[] = [];
  const kmsServer = https.createServer({ key, cert, minVersion: 'TLSv1.3', ecdhCurve: ML_KEM_ONLY }, (req, res) => {
    calls.push({ target: req.headers['x-amz-target'] as string | undefined, protocol: (req.socket as tls.TLSSocket).getProtocol() });
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/x-amz-json-1.1', connection: 'close' });
      res.end(JSON.stringify({ KeyId: KEY_ID, Plaintext: randomBytes(32).toString('base64'), CiphertextBlob: randomBytes(64).toString('base64') }));
    });
  });
  kms = { ...(await listen(kmsServer)), calls };
  writeFileSync(join(dir, 'child.mjs'), CHILD);
});

afterAll(async () => {
  await Promise.all(servers.map((server) => new Promise<void>((done) => server.close(() => done()))));
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('post-quantum key exchange on outbound TLS', () => {
  it(`runs on an OpenSSL that knows ${ML_KEM_ONLY} (3.5 or later)`, () => {
    const [major, minor] = process.versions.openssl.split('.').map(Number);
    expect({ node: process.version, openssl: process.versions.openssl, atLeast35: major > 3 || (major === 3 && minor >= 5) }).toMatchObject({ atLeast35: true });
  });

  it(`connects with Node's default settings to a server that accepts only ${ML_KEM_ONLY}`, async () => {
    expect(await handshake(mlKemOnly.port)).toEqual({ ok: true, protocol: 'TLSv1.3', reply: 'ok\n' });
  });

  it('refuses the same handshake when the client is limited to classical groups', async () => {
    const before = mlKemOnly.refused.length;
    const result = await handshake(mlKemOnly.port, CLASSICAL_ONLY);
    expect(result.ok).toBe(false);
    // It did reach the server's handshake, and the server refused it for the key exchange. The client can see the alert before the server's event fires.
    for (let waited = 0; mlKemOnly.refused.length === before && waited < 5_000; waited += 50) await new Promise((done) => setTimeout(done, 50));
    expect(mlKemOnly.refused.length).toBe(before + 1);
    expect(mlKemOnly.refused.at(-1)).toMatch(/key share|group|handshake/i);
  });

  it('control: the classically limited client connects to a server with Node defaults, so only the missing group refused it', async () => {
    expect(await handshake(nodeDefaults.port, CLASSICAL_ONLY)).toEqual({ ok: true, protocol: 'TLSv1.3', reply: 'ok\n' });
  });

  it(`the application's KMS client fetches a data key from an endpoint that accepts only ${ML_KEM_ONLY}`, async () => {
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      PROVIDER_MODULE,
      KEY_ID,
      KMS_URL: `https://127.0.0.1:${kms.port}`,
      NODE_EXTRA_CA_CERTS: join(dir, 'ca.pem'),
      AWS_ACCESS_KEY_ID: 'synthetic',
      AWS_SECRET_ACCESS_KEY: 'synthetic',
      AWS_EC2_METADATA_DISABLED: 'true',
    };
    const { stdout } = await run(process.execPath, ['--no-warnings', '--experimental-transform-types', join(dir, 'child.mjs')], { env, timeout: 45_000 });
    const line = stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`the child process printed no result: ${stdout.slice(0, 300)}`);
    expect({ child: JSON.parse(line.slice('RESULT '.length)), refused: kms.refused }).toEqual({ child: { ok: true, provider: 'kms', bytes: 32 }, refused: [] });
    expect(kms.calls).toEqual([{ target: 'TrentService.GenerateDataKey', protocol: 'TLSv1.3' }]);
  });
});
