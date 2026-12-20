# Contributing

- Branch every PR off `main`; never stack PRs.
- Backend: NestJS, TypeScript on Node >=22. Workspace: pnpm; an external dependency uses one version range in every package, and a workspace package is referenced as `workspace:*` (`pnpm test` fails otherwise). Python only under `sidecars/` (a sidecar is a small helper outside the TypeScript workspace. The public checkout holds one, `sidecars/report-lookup/`, a Python oracle that only the offline conformance tests run. The report-reader sidecar the backend starts, `sidecars/report-reader/`, is optional and private: it is not in this checkout).
- Parameterized SQL, every query tenant-scoped; no PHI in logs.
- A promise is awaited, handled or explicitly `void`ed: `pnpm lint` checks it with types (`scripts/lint/promise-rules.mjs`). A suppression names the rule and gives its reason after `--`; one that suppresses nothing fails lint.
- An import used only as a type is written `import type`, on its own line (`scripts/lint/type-imports.mjs`; `eslint --fix` writes it). In the backend, decorator metadata needs the runtime import, so the rule runs only with type information there; `pnpm test` fails if it does not.
- Source under `apps/*/{src,test}` and `packages/*/{src,test}` is formatted by Prettier (`.prettierrc.json`: width 180, single quotes): run `pnpm format`; `pnpm lint` fails on an unformatted file. A source file whose SHA-256 is recorded in the repository keeps its bytes and is listed in `.prettierignore` (`pnpm test` fails otherwise). `git blame` skips the one formatting commit when `git config blame.ignoreRevsFile .git-blame-ignore-revs` is set; GitHub skips it by itself.
- Changes to clinical logic need tests and a validation note in `docs/clinical-validation/`.
- Commits by agents carry a `Co-Authored-By` trailer.
- Database changes are **new numbered migrations** with a matching down file (never edit an applied one). Run the database tier before opening a PR: see docs/database.md. From migration 0028 each `.up.sql` starts with `-- compat: expand` or `-- compat: breaking` (use `breaking` when unsure); see "Migration labels" in docs/database.md.
- **Status entries are fragments.** A change that `docs/STATUS.md` would have described adds one file, `docs/status/YYYY-MM-DD-slug.md` (a `# Title` line, then `Date: YYYY-MM-DD`), so two pull requests never edit the same lines. Do not add sections to `docs/STATUS.md`. `pnpm status:index` prints the index, newest first; `pnpm test:ci-config` checks every fragment.
- Never put real patient data anywhere: not in the repository, not in tests, not in the dev database.
- **A green run without the database and S3 tiers proves nothing about the schema.** Those tiers are skipped (with a printed notice) unless TEST_DATABASE_URL / TEST_S3_ENDPOINT are set. CI sets them and fails the job if a tier prints that notice. See docs/database.md.
- The fake identity provider (packages/fake-idp) is TEST ONLY. Never deploy it, and never point production at it.
- Run `pnpm test:infra` after touching infrastructure/terraform: it fails if a security setting is weakened.
- `CLAUDE.md` only points at the documents above; put rules there, not in it. `pnpm test:ci-config` fails if it names a file that does not exist.

Reusable repository-scoped engineering skills and their evaluation commands are listed in [Engineering workflows](docs/engineering/workflows.md). They reference these working agreements and grant no additional permissions.

## Development setup

Requirements: Node.js 22.24.0 (CI pins this exact release), pnpm 10.28.0, Python 3 for the reader tests, and the PostgreSQL 16 client tools and `openssl` for the backup tests.

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm test:infra && pnpm test:ci-config && pnpm check:workflows
```

The database and S3 test tiers: the [verification matrix](docs/database.md#verification-matrix) says which command needs which service, what it skips and what CI runs on a pull request versus nightly; the exact local sequence is in [docs/STATUS.md](docs/STATUS.md#running-things-locally). A green run without them proves nothing about the schema.

Run one test file while iterating, instead of the whole suite:

```bash
pnpm --filter @telesphoros/frontend exec vitest run src/pages/WorklistPage.test.tsx
pnpm --filter @telesphoros/backend exec jest src/<path-to-test>.test.ts
```

This runs only that file's runner; the script tests in the frontend's `pnpm test` still run in CI.

What you can do with the repository alone, and what access only the founder holds today (AWS, the private release folder, DNS): [docs/ops/team-access.md](docs/ops/team-access.md).

## Reporting bugs and proposing changes

Use the issue forms. Do not put patient data, real reports, identifiers or credentials in an issue, a pull request or a log excerpt. Report security problems through [SECURITY.md](SECURITY.md), never in a public issue.

## Pull requests

- Each pull request states one intention. Describe what was verified by hand, and say whether an AI tool produced any part of it.
- Required checks are listed in [docs/ops/ci-cd.md](docs/ops/ci-cd.md). Changes to them, or to the ruleset, are maintainer decisions.

### First pull request

Before opening your first PR, check the three guards that fail silently for newcomers:

- A new string in a word table (`apps/frontend/src/lib/words/*.ts`) needs a matching row in `docs/design/spanish/ls3-*.md`, or the LS3 list test fails.
- Deleting or renaming a component may need an edit to `apps/frontend/scripts/branding-policy.json`, which lists the files the branding guard checks.
- Every PR adds one status fragment, `docs/status/YYYY-MM-DD-slug.md` (see "Status entries are fragments" above).

## Code of conduct

Everyone who takes part in this project follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Contributor licence

Telesphoros is proprietary software (see [LICENSE](LICENSE)). A contributor
licence agreement (CLA) is pending counsel's review. Until it is in place,
outside code contributions cannot be merged.

- Issues and review comments are welcome. A code pull request requires the
  permissions described in [LICENSE](LICENSE); an invitation to contribute
  does not itself grant a licence to run or modify the software.
- A pull request from an outside contributor will **not be merged** until the
  CLA exists and you have signed it. It will be held open, not closed, and the
  hold reason will be stated on the PR.
- If you would rather not wait, open an issue describing the change instead;
  the maintainer may implement it directly.

Do not include patient data, real reports, identifiers, or credentials in any
issue or pull request.

## Merging to `main`

- `main` is protected by a ruleset (`.github/rulesets/main.json`, steps in [docs/ops/ci-cd.md](docs/ops/ci-cd.md)): a pull request is required, and
  `verify`, `database-and-storage`, `browser`, `terraform`, `secret-scan` and `image` must be green. Force pushes and deletion are blocked.
- **Required approvals are 0 while there is one maintainer** (the author cannot approve their own PR). When a second
  maintainer is added, the policy becomes **1 approval + the checks**, with code-owner review required for the paths in `.github/CODEOWNERS`.
- Every GitHub Action is pinned to a commit SHA; Dependabot updates them. Run `pnpm test:ci-config` after touching `.github/`.
- Secrets never go in the repository. `secret-scan` checks the whole history; explicit exceptions (test vectors, a dummy Moto secret-container name, the migration hash list) are in `.gitleaks.toml`, scoped by path, rule and line shape, never by commit hash, so they survive a history rewrite.
