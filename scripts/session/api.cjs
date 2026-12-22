// The API for a usability session, configured by its environment as the deployed one is, but on loopback only: dist/main.js listens on every interface.
const { createRequire } = require('node:module');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');

async function main() {
  const fromBackend = createRequire(path.join(root, 'apps/backend/package.json'));
  fromBackend('reflect-metadata');
  const { NestFactory } = fromBackend('@nestjs/core');
  const { Logger } = fromBackend('nestjs-pino');
  const { AppModule } = require('../../apps/backend/dist/app.module');
  const { configureApp } = require('../../apps/backend/dist/app.factory');
  const { loadEnv } = require('../../apps/backend/dist/config/env');
  const { installGracefulShutdown } = require('../../apps/backend/dist/common/graceful-shutdown');
  const env = loadEnv();
  const app = await NestFactory.create(AppModule.register(env), { bufferLogs: true, abortOnError: false });
  app.useLogger(app.get(Logger));
  configureApp(app, { corsOrigins: env.CORS_ALLOWED_ORIGINS });
  await app.listen(env.PORT, '127.0.0.1');
  installGracefulShutdown(app, app.getHttpServer());
}
// The configuration's own message names settings and rules, never a value. Any other error is named by its code only: a message can carry an address.
main().catch(error => {
  const reason = /^Invalid environment configuration/.test(error.message) || error.name === 'KnowledgeLoadError' ? error.message : error.code || error.name;
  console.error('Session API failed to start:', reason);
  process.exit(1);
});
