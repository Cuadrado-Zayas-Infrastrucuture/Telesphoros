// The session issuer for local, synthetic use (DATA-01), always on loopback (the deployed entry, dist/issuer/main.js, listens on every interface).
// Required: `startReviewIssuer`, for the checks that start the API in their own process (a free port, the review database's issuer login).
// Run: a separate process configured by its environment exactly as the deployed one (the review launcher and the PostgreSQL browser suite).
const path = require('node:path');

async function startReviewIssuer(idp, clientId = 'fake-client-id') {
  const { startIssuer } = require(path.resolve(__dirname, '../../apps/backend/dist/issuer/issuer-app'));
  const issuer = await startIssuer({
    nodeEnv: 'test', port: 0, databaseTls: 'disable',
    databaseUrl: `postgresql://demo_issuer@127.0.0.1:${process.env.LOCAL_REVIEW_PG_PORT || '54359'}/synthetic_review`,
    cognito: { issuer: idp.issuer, clientId, jwksUri: `${idp.issuer}/.well-known/jwks.json` },
  }, { host: '127.0.0.1', port: 0 });
  return { url: `http://127.0.0.1:${issuer.port}`, stop: () => issuer.stop(1000) };
}

async function main() {
  const { loadIssuerEnv } = require(path.resolve(__dirname, '../../apps/backend/dist/issuer/issuer-env'));
  const { startIssuer } = require(path.resolve(__dirname, '../../apps/backend/dist/issuer/issuer-app'));
  const issuer = await startIssuer(loadIssuerEnv(process.env), { host: '127.0.0.1' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => issuer.stop(1000).then(() => process.exit(0), () => process.exit(1)));
}
module.exports = { startReviewIssuer };
// A name or a code only: a message can carry the database address.
if (require.main === module) main().catch(error => { console.error('Local session issuer failed to start:', error.code || error.name); process.exit(1); });
