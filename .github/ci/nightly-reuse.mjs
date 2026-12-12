// The nightly does nothing when an earlier nightly already passed every required check and the standalone
// PostgreSQL profile at this commit of main. API-only: it reads no git history and no changed files.
// A refusal — the wrong event, no earlier nightly, a skipped or failed check, an API error — writes reuse=false,
// so the nightly runs in full. Never throws for a refusal; only a missing GITHUB_OUTPUT fails the step.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findVerifiedRun, githubApi, mainReuse, requiredChecks, runIdentity } from './reuse-api.mjs';

/** The verifying nightly run, or null with the reason reuse is refused. */
export async function proveNightly(env, { api }) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref } = env;
  if (event !== 'schedule' || ref !== 'refs/heads/main') return { run: null, reason: `${event} on ${ref} is not the nightly` };
  const { identity, reason: identityReason } = runIdentity(env);
  if (!identity) return { run: null, reason: identityReason };
  const run = await findVerifiedRun(api, identity.repository, { event: 'schedule', head: identity.sha, required: [...requiredChecks, 'service-postgres'] });
  if (run) return { run, reason: `main at ${identity.sha} already passed the full nightly run ${run.id}` };
  return { run: null, reason: `no earlier nightly passed every check and the PostgreSQL profile at ${identity.sha}` };
}

/** Entry point for the workflow: write reuse=true or reuse=false. */
export async function main(env = process.env, deps = { api: githubApi(env) }) {
  return mainReuse(env, (e) => proveNightly(e, deps));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
