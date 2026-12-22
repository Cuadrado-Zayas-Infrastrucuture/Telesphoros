# One command starts the usability session stack

Date: 2026-12-22

`pnpm demo:session` starts the stack the [usability protocol](../design/clinical-workspace-usability-protocol.md) needs, on this machine only, with its synthetic data. Ctrl+C stops it and deletes the database, the files and the keys. See [its README](../../scripts/session/README.md).

- **Data:** `scripts/session/data.cjs` is the one list. The seed creates it through the API's own routes.
- **Task 11 can now run.** Each start signs a temporary copy of the synthetic gene modifier list with two throwaway keys. That copy says `synthetic: false`, because the API refuses a list marked synthetic. The founder approved this on 2026-12-22 for the temporary copy only. The committed fixture is unchanged, and the notice still carries `SYNTHETIC TEST FIXTURE - not FDA content`.
- **CI:** the `browser-demo` job runs `pnpm test:session`, which checks tasks 10, 11 and 12 through the API, and the teardown.
- **Unchanged:** the API, the screens, the migrations, the committed fixtures and staging.
- **Open:** task 6 is skipped, because this build has no way to create a withdrawn result (slice S2 of the plan). Nobody has yet opened this stack in a browser or run it on macOS. See the [verification record](../verification/usability-session-stack.md).
