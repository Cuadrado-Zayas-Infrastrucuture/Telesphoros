// Proof for tree reuse on a push to main: the same commit already passed a complete run, so the push run has
// nothing left to prove. Either:
//   A. A completed, successful merge_group run of THIS workflow on this repository verified exact head_sha M with all required checks succeeding; OR
//   B. The ruleset requires a pull request to be up to date with main before it merges, so the merged head P contains main's previous tip B, and
//      the merge commit M that lands on main has exactly P's tree. The pull-request run tested the merge of P with the main of that moment, which
//      is also P's tree (that main is an ancestor of B, hence of P). M is therefore the same files that run already verified. The push run is
//      allowed to skip only when ALL of this holds, each proved here and not assumed:
//   1. the event is a push to refs/heads/main;
//   2. M is a two-parent merge commit (parents B and P); a squash or rebase merge has no recorded head, so reuse is refused (the later rules may still apply);
//   3. tree(M) equals tree(P) and P contains B (git merge-base --is-ancestor B P);
//   4. a completed run of THIS workflow on this repository (not a fork) exists for event pull_request with head_sha P and conclusion success;
//   5. that run's latest attempt shows each required check as a job that completed with conclusion success. A skipped job does not count:
//      a draft or documentation-only run reports every check as skipped, and a skipped check proves nothing about code.
//      Exceptions: when what the merge brings in (B..M) would skip terraform/terraform-lint (rule 3), image (rule 5), or database-and-storage (rule 6)
//      on this push too, those checks may be success OR skipped; they must still be present and completed, and every other required check must be success.
//      A diff that cannot be read keeps the strict rule.
//
// Condition B stays while the merge queue's live state is unverified: the ruleset file pins the merge_queue rule and
// ci.yml has the merge_group trigger, but the last repo record (docs/status/2026-12-01-ci-enable-merge-queue.md) lists
// enabling the rule in the live ruleset (id 25757909) as a founder follow-up with no completion record found, and the
// live ruleset cannot be read from the API available here. Dropping B is a small follow-up once that sync is confirmed:
// with the queue live, condition A fires first and B never triggers; without it, B is the only reuse a merge gets, and
// a non-queue merge that B refuses simply runs the full push run — safe, never wrong.
// API + git only: it reads no changed-file list. A refusal writes reuse=false, so the push runs in full.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { classify, terraformChecks } from './scope-classify.mjs';
import { findVerifiedRun, githubApi, mainReuse, requiredChecks, runIdentity } from './reuse-api.mjs';

const sha40 = /^[a-f0-9]{40}$/;

/** { sha, parents } of a commit, from `git rev-list --parents -n1`. */
export function parentsOf(git, sha) {
  const [self, ...parents] = git(['rev-list', '--parents', '-n1', sha]).trim().split(' ');
  if (self !== sha || ![self, ...parents].every((s) => sha40.test(s))) throw new Error('unreadable commit');
  return parents;
}

/** The verifying run, or null with the reason reuse is refused. */
export async function proveReuse(env, { git, api }) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref } = env;
  if (event !== 'push' || ref !== 'refs/heads/main') return { run: null, reason: `${event} on ${ref} is not a push to main` };
  const { identity, reason: identityReason } = runIdentity(env);
  if (!identity) return { run: null, reason: identityReason };
  const { sha, repository } = identity;
  const mgRun = await findVerifiedRun(api, repository, { event: 'merge_group', head: sha, required: requiredChecks, skippable: [] });
  if (mgRun) return { run: mgRun, reason: `commit ${sha} was verified by merge-queue run ${mgRun.id}; all ${requiredChecks.length} required checks succeeded there` };
  const parents = parentsOf(git, sha);
  if (parents.length !== 2) return { run: null, reason: `${parents.length} parents: only a two-parent merge commit records the pull-request head` };
  const [base, head] = parents;
  const tree = git(['rev-parse', `${sha}^{tree}`]).trim();
  if (!sha40.test(tree) || git(['rev-parse', `${head}^{tree}`]).trim() !== tree) return { run: null, reason: 'the merge commit tree differs from the pull-request head tree' };
  try {
    git(['merge-base', '--is-ancestor', base, head]);
  } catch {
    return { run: null, reason: 'the pull-request head does not contain the previous main tip' };
  }
  const brought = classify(git(['diff', '--name-only', '-z', '--no-renames', base, sha]).split('\0').filter(Boolean));
  const skippable = [
    ...(brought && !brought.terraform ? terraformChecks : []),
    ...(brought && !brought.image ? ['image'] : []),
    ...(brought && !brought.services ? ['database-and-storage'] : []),
  ];
  const run = await findVerifiedRun(api, repository, { event: 'pull_request', head, required: requiredChecks, skippable });
  const which = skippable.length
    ? `the other ${requiredChecks.length - skippable.length} required checks succeeded there, and ${skippable.join(', ')} succeeded or were skipped as this push would skip them`
    : `all ${requiredChecks.length} required checks succeeded there`;
  if (run) return { run, reason: `tree ${tree} was verified by pull-request run ${run.id} at head ${head}; ${which}` };
  return { run: null, reason: `no successful pull-request run with all required checks found for head ${head}` };
}

const gitCommand = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Entry point for the workflow: write reuse=true or reuse=false. */
export async function main(env = process.env, deps = { git: gitCommand, api: githubApi(env) }) {
  return mainReuse(env, (e) => proveReuse(e, deps));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
