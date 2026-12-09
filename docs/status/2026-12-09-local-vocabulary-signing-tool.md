# Local Two-Pharmacist Vocabulary & Help-Content Signing Tool

Date: 2026-12-09

## Summary
Added a localhost-only signing workbench and scriptable CLI (`pnpm vocab:sign`) under `scripts/local-review/` to streamline two-pharmacist sign-off for:
- Frozen vocabulary amendments (`docs/design/plans/vocabulary-amendment-ambiguity-and-phenoconversion.md`)
- Clinical validation notes (`docs/clinical-validation/step2-phenoconversion-engine.md`, `docs/clinical-validation/ambiguity-to-action-resolver.md`)
- Help-content glossary entries and articles (`packages/help-content/src/glossary.en.json`, `packages/help-content/src/help.en.json`)

## Safety & Verification Invariants
- Enforces two independent pharmacists (distinct normalized names, non-empty roles, valid `YYYY-MM-DD` dates).
- Runs zero-reassurance and plain-text checks before allowing any sign-off.
- Records tamper-evident SHA-256 content digests on signed markdown documents (`telesphoros-pharmacist-signoff/1`) verified via `pnpm vocab:sign -- --verify`.
- Does not sign any clinical document or glossary entry in this PR; all existing clinical/help artifacts remain in `draft` until signed by the founders.
