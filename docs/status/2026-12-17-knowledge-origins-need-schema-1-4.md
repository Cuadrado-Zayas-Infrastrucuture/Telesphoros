# Origins `dpwg` and `fda` need schema 1.4

Date: 2026-12-17

Pull request 658 added the origins `dpwg` and `fda` but accepted them in schema 1.3 files. Spec 054 says a 1.3 file must not use them. The knowledge schema now refuses either origin, on a gene map or a guideline cell, unless the file declares schema 1.4. No file states either origin, so nothing existing changes, and production still refuses both in any version.

What changed: `packages/cpic-schema/src/knowledge.ts`, its tests, the loader's tests (their files now declare 1.4), `docs/cpic-integration.md` and spec 033 K2-3.
