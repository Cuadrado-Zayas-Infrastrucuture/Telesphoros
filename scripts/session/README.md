# The usability session stack

`pnpm demo:session` starts everything a usability session needs on this machine, with the data that [the protocol](../../docs/design/clinical-workspace-usability-protocol.md) lists. Everything is synthetic and local. It is not a deployment, and nothing here is approved for clinical use.

## Start and stop

Prepare the tools as [Start here](../../docs/start-here.md#1-prepare-the-tools) says: Node 22, pnpm, PostgreSQL 16 and the pinned Moto, with `LOCAL_PG_BIN` and `MOTO_SERVER` set (or both on `PATH`). Then, from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm demo:session
```

It builds the API and the screens, seeds the data, and prints one line that starts with `Session ready:`, with the address to open. Sign in as **alice**, the participant.

- **Start it on the day of the session.** One follow-up is due "today", counted when the stack starts.
- **Ctrl+C stops it** and deletes the database, the uploaded files and the keys. Stopping takes about six seconds. pnpm then prints `Command failed`, which is only its way of reporting the Ctrl+C.
- **Each start is a new, identical set of data.** Stop and start between participants.
- If a service ends by itself, the whole session stops and says which one.

For task 1 ("Attach this report for SYN-2041"), give the participant `data/fixtures/pgx-structured-demo/package.json`.

## What it starts

Six services, on 127.0.0.1 only. Each port can be changed:

| Service | Port | Setting |
| --- | --- | --- |
| Screens, built as staging's are | 4173 | `SESSION_WEB_PORT` |
| Fake identity provider | 4010 | `SESSION_IDP_PORT` |
| API | 3010 | `SESSION_API_PORT` |
| Session issuer | 3013 | `SESSION_ISSUER_PORT` |
| Moto, which stands in for S3 | 5558 | `SESSION_MOTO_PORT` |
| PostgreSQL 16, database `synthetic_session` | 54483 | `SESSION_PG_PORT` |

The database cluster, the built screens, the logs and the signed list are in one new directory under the system's temporary directory. The ready line names it. No service inherits this shell's environment, so no cloud credential reaches one. The API's rate limit is off, because the seed makes a few hundred calls in seconds.

## What it refuses

- `KNOWLEDGE_SIGNER_KEYS` or `SIGNED_KNOWLEDGE_DIR` set, even to nothing: a session never uses real signing keys or real knowledge.
- `NODE_ENV=production`.
- A port that is in use, or a wrong version of Node, PostgreSQL or Moto.

## The data

[data.cjs](data.cjs) is the list. The seed creates it through the API's own routes, signed in as synthetic people: hal uploads and records, gina reviews. It never writes to a table. The clinic and its members are the exception: no route creates them, so they are registered as an operator does it, with `scripts/local-review/seed.cjs`.

**Not in this build: a withdrawn result (task 6).** Only the lab-report pipeline can withdraw one, and the API does not run that pipeline beside the synthetic assessment.

## The medication notice (task 11)

The API loads a gene modifier list only when it is signed by two known keys and is not marked synthetic. So [gene-modifiers.cjs](gene-modifiers.cjs) writes a copy of the committed fixture into the run's directory, with:

- one entry, which lists hydralazine as an inhibitor of the invented gene `GENEA`;
- `synthetic: false`, which the founder approved on 2026-12-22 for this temporary copy only;
- two signatures, by keys made in memory for that run. Only their public halves leave that step.

The copy keeps the fixture's source text, `SYNTHETIC TEST FIXTURE - not FDA content`, and the notice carries it. The committed fixture is never changed.

**Before the first participant, open SYN-307** and confirm that the notice on the `GENEA` card shows `SYNTHETIC TEST FIXTURE - not FDA content` as its source. The test below reads the API's answer, not the screen. If the text is missing, do not run the session.

## Checking it

`pnpm test:session` starts the stack, checks what a machine can of tasks 10, 11 and 12, stops it, and checks that nothing is left. CI's `browser-demo` job runs it. Build first: `pnpm --filter @telesphoros/backend build && pnpm --filter @telesphoros/fake-idp build`. It does not look at a screen. See the [verification record](../../docs/verification/usability-session-stack.md).

## After a crash

If the terminal was closed or the launcher was killed, services may still be running and their directory remains. Look for them, and stop only those whose path contains `telesphoros-session-`:

```sh
ps ax -o pid,command | grep telesphoros-session-
```

Then delete that `telesphoros-session-…` directory. It holds synthetic data only.
