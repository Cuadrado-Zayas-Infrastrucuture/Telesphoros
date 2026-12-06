// Run inside the real image by the existing rehearsal, with no network (docs/design/plans/post-quantum-readiness.md, slice A). It proves the Node the
// image ships offers the hybrid post-quantum key exchange X25519MLKEM768 by default: a loopback server that accepts only that group, and a client with
// Node's default settings (what the AWS SDK and pg use) must connect. Defect injection: the same client limited to classical groups is refused. Control:
// that limited client connects to a server with Node's defaults. It reuses the rehearsal's API certificate for 127.0.0.1: TLS_CERT_PEM and TLS_KEY_PEM
// (passed as -e, as every production-mode container gets them, since user 10001 cannot read the host's key file) and the authority at /test/ca.crt.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const tls = require('node:tls');
const cert = process.env.TLS_CERT_PEM;
const key = process.env.TLS_KEY_PEM;
const ca = fs.readFileSync(process.argv[2] ?? '/test/ca.crt', 'utf8');
assert.ok(cert && key, 'TLS_CERT_PEM and TLS_KEY_PEM are required');
const ML_KEM_ONLY = 'X25519MLKEM768';
const CLASSICAL_ONLY = 'X25519:P-256';

function server(groups) {
  const s = tls.createServer({ key, cert, minVersion: 'TLSv1.3', ...(groups ? { ecdhCurve: groups } : {}) }, (socket) => socket.end('ok\n'));
  return new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve(s)));
}

function handshake(port, groups) {
  return new Promise((resolve) => {
    let reply = '';
    let protocol = null;
    const socket = tls.connect({ host: '127.0.0.1', port, ca, ...(groups ? { ecdhCurve: groups } : {}) }, () => {
      protocol = socket.getProtocol();
    });
    socket.setEncoding('utf8');
    socket.setTimeout(10000, () => socket.destroy(new Error('the handshake timed out')));
    socket.on('data', (chunk) => {
      reply += chunk;
    });
    socket.on('end', () => resolve({ ok: true, protocol, reply }));
    socket.on('error', (error) => resolve({ ok: false, message: error.message }));
  });
}

(async () => {
  const runtime = `Node ${process.version}, OpenSSL ${process.versions.openssl}`;
  let mlKem;
  try {
    mlKem = await server(ML_KEM_ONLY);
  } catch (error) {
    throw new Error(`${runtime} cannot offer ${ML_KEM_ONLY}: ${error.message}`);
  }
  const defaults = await server();
  try {
    assert.deepEqual(await handshake(mlKem.address().port), { ok: true, protocol: 'TLSv1.3', reply: 'ok\n' }, `${runtime}: default client to an ${ML_KEM_ONLY}-only server`);
    const refused = await handshake(mlKem.address().port, CLASSICAL_ONLY);
    assert.equal(refused.ok, false, `${runtime}: a classically limited client must be refused by an ${ML_KEM_ONLY}-only server`);
    assert.deepEqual(await handshake(defaults.address().port, CLASSICAL_ONLY), { ok: true, protocol: 'TLSv1.3', reply: 'ok\n' }, `${runtime}: control`);
  } finally {
    mlKem.close();
    defaults.close();
  }
  console.log(`post-quantum TLS: ${runtime} offers ${ML_KEM_ONLY} by default; a client limited to classical groups is refused, and connects to a default server`);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
