# Plan: spec 053, slice C3, the backend route for Help's model path, off

**Status**: **Approved by the founder on 2026-11-30: C3-D1 to C3-D3 as recommended (section 7).** Plan only: no code or test changes. Read against `main` at
`c2c62542`, after #507, #509 and #513 (C2: the help lane and its gate) and the three dependency bumps.

C3 connects the backend to the help lane that C2 built, and keeps it **off everywhere**:
- the AI service exports the help lane, with the articles bundled in, so the backend can load it;
- one backend route sends the question, the screen and the person's roles to the lane, and returns the model answer or the C1 answer;
- the help lane gets its own caps in the database, so Help can never spend the clinical lane's budget;
- a switch that is off by default, and that configuration refuses to turn on until C4 adds a real model.

Nothing on screen changes. The Help drawer keeps answering with C1, in the browser, and nothing calls the route yet.

## 1. What exists to build on

Read on `main`:
- **The help lane** (`apps/ai-service/src/help/`): `runHelpAnswer(question, port, options)` returns the outcome and a receipt that holds
  ids, codes and counters only. The checks HC1 to HC6, the label and the fallback are all inside it. Its gate runs in `verify`.
- **The AI service is not used by the backend at all yet.** Its entry exports only the synthetic kernel, and two guards keep it that way:
  - `test/boundaries.test.ts`, "the dormant harness is not exported from the package entry";
  - `test/durable-surface.test.ts` P2-01, "the root entry reaches only P1 source and zod".

  It is built with tsup, which leaves dependencies out of the bundle. `packages/help-content` is source-only (its `main` is TypeScript),
  so the built AI service cannot load it at run time as things stand.
- **The backend's switch pattern** (`apps/backend/src/lab-reports/pipeline-switch.ts`, `docs/ops/synthetic-assessment-switch.md`):
  - a setting in `config/env.ts` (`SYNTHETIC_ASSESSMENT`), `disabled` by default, which configuration validation refuses in the wrong
    environment;
  - routes that answer 503 while it is off, checked after sign-in (401) and role (403), so a caller learns nothing more;
  - a test that lists every route a switch opens.
- **Rate limits** (`apps/backend/src/rate-limit/`): per person per minute, in three classes, `read`, `write` and `expensive`. They are kept in
  memory, so they are not caps on spend.
- **Budgets in the AI service** (`src/budgets.ts`): in memory only (`SyntheticBudgets`). No model caps exist in the database for either
  lane yet.
- **The API image** (`infrastructure/docker/api.Dockerfile`) builds the backend with its workspace libraries and deploys only production
  dependencies. `scripts/workspace-build/workspace.cjs` builds the libraries in a fixed list: `shared-types`, `cpic-schema`, `fake-idp`
  and `jobs`.

## 2. Two pull requests

| PR | What | Touches |
| --- | --- | --- |
| **C3a** | The AI service exports the help lane, with `packages/help-content` bundled into its build. The backend depends on it, and the image builds it. No route yet | `apps/ai-service`, `apps/backend/package.json`, `scripts/workspace-build`, `pnpm-lock.yaml` |
| **C3b** | The route, the switch, the caps in the database (C3-D1), the receipt line (C3-D3), and their tests, including the database tier | `apps/backend`, a migration, `docs/ops` |

Each is its own branch off `main`, never stacked, and they merge in order. C3a is separate because it changes what the image contains,
and that is easier to review on its own.

## 3. C3a: the help lane, exported and bundled

- **Exported.** `src/index.ts` adds `runHelpAnswer` and its types (`HelpQuestion`, `HelpLaneOptions`, `HelpLaneOutcome`, `HelpReceipt`),
  plus the `ModelPort` type the backend needs to pass a port. Nothing else from the harness is exported: not the clinical lane, the prompts,
  the scripted client or the evaluation set.
- **The two guards are narrowed, not removed:**
  - the "not exported" guard names exactly what the entry may export, so adding anything else still fails;
  - P2-01 lists the modules the entry may now reach (`help-content`, `shared-types`'s drug list), and still refuses `durable`, `jobs`,
    `pg` and test fixtures.
- **Bundled.** `tsup.config.ts` lists `@telesphoros/help-content` in `noExternal`, so the built AI service carries the rule, the search and
  the articles. `help-content` moves to the AI service's `devDependencies`, so the deployed image does not also carry its TypeScript source.
  The dependency-list test in `boundaries.test.ts` changes to match.
- **A test of the built package.** It requires `dist/index.cjs` (what the backend loads) and calls `runHelpAnswer` with a scripted port on a
  refused question. It fails if the build cannot load the articles.
- **The backend depends on it.** `apps/backend/package.json` adds `@telesphoros/ai-service`. `workspace.cjs` adds `ai-service` to its
  libraries, after `jobs` and `shared-types`, and the backend's `prebuild`, `pretypecheck` and `pretest` prepare it. The lockfile gains one
  link entry.
- **The image.** The Dockerfile builds the backend as it does now, and pnpm builds the AI service first because the backend depends on it.
  The production-dependency comparison (`dependency-graph.cjs`) must still pass. The `image` job is the proof.

## 4. C3b: the route, behind the switch

### The switch (FR-H11)

- A setting, `HELP_MODEL`, `disabled` or `enabled`, `disabled` by default.
- **Configuration validation refuses `enabled` everywhere in C3**, with the reason "no model adapter exists yet (spec 053 C4)". It also
  refuses it, permanently, in production until the BAA is recorded (FR-H8), like `SYNTHETIC_ASSESSMENT`. C4 replaces the first rule with
  the adapter's own settings.
- The route's tests build the module with the switch on and a scripted port supplied directly, without going through configuration.
- A test lists every route the switch opens: exactly one.

### The route

`POST /help/answer`, for every signed-in role (Help is for everyone):

| Order | Check | Answer |
| --- | --- | --- |
| 1 | Signed in | 401 |
| 2 | A product role | 403 |
| 3 | The switch | 503 `HELP_MODEL_OFF` while off (C3-D2) |
| 4 | The body: `question` (1 to 500 characters) and `pathname` (an app path, at most 200) | 400 |
| 5 | Rate limit, class `expensive`, per person | 429 |

- **What goes to the lane:** the question, the screen read from `pathname`, and the person's **roles from their session**, never from the
  request body. Nothing else about the person, and no patient data (R1, FR-H1).
- **What comes back:** the released answer (label, sentences, cited articles, their links), or the C1 answer. The reason a model answer was
  withheld is never in the response.
- **One answer per question.** One attempt, no repair, with the lane's deadline (`HELP_LIMITS`).

### The caps (FR-H10, C3-D1)

- A migration adds the help lane's own usage counters: one row per tenant per day and one for the whole fleet per month, each with a cap.
  The table has row-level security like every tenant table, and the backend can only add to a counter, never lower it.
- The lane reserves one unit **only when it is about to call the model**: a refused question, no good match or no signed article costs
  nothing. Over either cap, the person gets the C1 answer, with the new reason `OVER_CAP` in the receipt. This needs one small change in
  the lane: an `admit` step that `runHelpAnswer` calls just before the port.
- The caps' values are settings, and C4 sets them. Until then they are 0, which means "never call the model".
- The database tier tests the counters: a race between two requests at the cap, another tenant's row unreachable, and a counter that
  cannot be lowered.

### Nothing stored (FR-H9, C3-D3)

- **No text is kept.** Not the question, the answer, or a digest of either: not in a table, a log or an error.
- **The receipt is one structured log line per question:** the task, the template and model identity, the outcome, the reason code, the
  check codes, the cited ids and the counters. That is enough for C4's monitor to count releases and withholdings by reason.
- **A scan test** runs the evaluation set's questions through the route with the switch on and a scripted port. It captures every log line
  and response header, and fails if any question or answer text appears.

### The runbook

`docs/ops/help-model-switch.md` describes the switch, what it opens, why it cannot be turned on in C3, and what C4 must add first. It does
not describe a Terraform change: C3 adds none.

## 5. What does not change

- **What Help shows.** The drawer keeps C1, computed in the browser. Pointing the drawer at the route, and showing C1 when the route
  answers 503 or fails, belongs to C4's plan, once there is a model to call.
- The help lane's checks, its gate and its pinned digests. The `admit` step is new, and the gate's tests cover it.
- The clinical lane.
- No Terraform, host, key, model or spend. Nothing is applied.

## 6. Risks

- **The image.** C3a changes what the API image contains. The `image` job builds it and runs its smoke test, and the production-dependency
  comparison must pass. If bundling fails there, C3a stops before any route exists.
- **The articles are in the image twice:** in the frontend bundle and in the API. They are built from one package, at one commit, so they
  cannot drift apart within a release.
- **A cap that is never exercised for real.** Until C4, the counters are tested only with a scripted model. The database tier is what
  proves the schema (STATUS.md), so C3b is not ready until it is green.

## 7. Decisions for the founder

- **C3-D1. Where the help lane's caps live.** **Decided 2026-11-30: as recommended (in the database, in C3b).**
  - **Recommended:** in the database, in C3b, as help-lane.md FR-H10 says. Every API task shares them, they survive a restart, and C4
    only sets the numbers.
  - **Alternative:** leave the caps to C4. C3 cannot be switched on anyway, so C3b would only add the route, with the per-person rate limit.
    It is a smaller PR, but C4 would then add a migration and a host in the same slice.
- **C3-D2. What the route answers while the switch is off.** **Decided 2026-11-30: as recommended (503 `HELP_MODEL_OFF`).**
  - **Recommended:** 503 `HELP_MODEL_OFF`, as the synthetic assessment's routes do, after sign-in and role. The drawer keeps using C1 in
    the browser, and C4 makes it show C1 whenever the route does not answer.
  - **Alternative:** the route answers with the C1 answer, computed on the server, even while off. The drawer could then always call the
    server, but it would send every question to the server for no gain while the model is off.
- **C3-D3. Where the receipt goes.** **Decided 2026-11-30: as recommended (one log line, no text).**
  - **Recommended:** one structured log line per question, holding no text. C4's monitor counts from the logs, and nothing new is stored.
  - **Alternative:** a database table of receipts. It is queryable and kept longer, but it is a new table of usage by person, which
    needs its own retention rule and review.

## 8. How this plan was checked

Read from `main` at `c2c62542`:
- spec 053 (sections 4a, 5, 6 and 7) and help-lane.md (sections 6 and 8);
- `apps/ai-service`: `package.json`, `tsup.config.ts`, `src/index.ts`, `src/budgets.ts`, `src/help/answer.ts` and `contracts.ts`,
  `test/boundaries.test.ts`, `test/durable-surface.test.ts`;
- `apps/backend`: `package.json`, `src/config/env.ts`, `src/lab-reports/pipeline-switch.ts` and `structured-assessment.controller.ts`,
  `src/rate-limit/`, `src/logger-options.ts`;
- `infrastructure/docker/api.Dockerfile` and `dependency-graph.cjs`, `scripts/workspace-build/workspace.cjs`;
- `docs/ops/synthetic-assessment-switch.md`.

No code ran.
