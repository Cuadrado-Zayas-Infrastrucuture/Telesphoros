# Spec 053 slice C3a: the help lane, exported and bundled

Date: 2026-11-30

The first of C3's two pull requests ([plan](../../specs/053-help-chat/plan-slice-c3.md) section 3). The backend can now load the help lane,
but nothing calls it yet:
- `apps/ai-service` exports `runHelpAnswer` and its types from `src/help/index.ts`, and nothing else new. A test lists every export of the
  package entry.
- Help's articles and engine (`packages/help-content`, source-only) are compiled into the AI service's build, so the backend never needs the
  TypeScript source at run time. A test builds the package, loads the built file, and checks it answers exactly as the source does.
- The backend depends on `@telesphoros/ai-service`, and the workspace builds it with the other shared libraries, in dependency order, as one
  batch. The service jobs' evidence names the new library list.

No route, setting, migration or model. What Help shows is unchanged.
