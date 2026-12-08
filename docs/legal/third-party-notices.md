# Third-party notices

Telesphoros itself is proprietary software of Cuadrado Zayas Infrastructure LLC.
See [LICENSE](../../LICENSE): no licence is granted to use, copy, modify, merge,
publish, distribute, sublicense, or sell any part of it without prior written
permission. This file does not change that. It records the terms and attribution
for third-party content Telesphoros reuses, and — just as importantly — what is
still unlicensed.

> **Status:** draft for counsel, like `privacy-policy-draft.md` in this folder.
> Figures below are the last verified baseline, not a live clearance. Update
> this file in the same pull request as any change to the content it describes.

## Medication ingredient list — NLM / RxNorm and FDA

The medication ingredient list is built from CPIC-associated ingredient data and
RxNorm (U.S. National Library of Medicine) data, and its display is currently
FDA-only. The following attribution and currency requirements come from
`docs/ops/medication-list-maintenance.md`, which is the procedure that governs
this list:

- Preserve NLM attribution and the currency notice in both the shipped artifact
  and the patient-page information disclosure.
- Preserve the FDA-only scope of the display.
- Record, at each review, the CPIC and RxNorm releases, the retrieval timestamp,
  the source properties and the content version.

Last verified baseline (retrieved 2026-11-01; recorded in
`docs/ops/medication-list-maintenance.md` and
`docs/verification/patient-medications.md`): 297 ingredients, CPIC associated
release v1.61.0, RxNorm 05-Oct-2026. Re-verify these figures at the next monthly
review (issue #246) — do not treat them as current.

## CPIC guideline content — terms to be confirmed

CPIC guideline content is versioned in `knowledge/` and gated by the signed-
content rules in `docs/cpic-integration.md`: a reviewed, non-synthetic file must
state its source's licence and redistribution terms in its `provenance` record
(`provenance.license` and `provenance.redistribution` may not be `unknown`),
and the reviewer states what the source's licence allows before signing.

**To be confirmed with CPIC's terms:** CPIC's own licence and attribution
requirements for guideline content are not summarised anywhere in this
repository (verified by search, 2026-12-08). Before the first real CPIC module
is signed and released (the private codeine + CYP2D6 module is the candidate),
record here:

- the CPIC licence or terms that govern reuse of the guideline text,
- the exact attribution wording CPIC requires, and
- whether redistribution of the compiled guideline is permitted, and under
  what conditions.

Until that is recorded, no CPIC content may be treated as cleared for
redistribution. Today `knowledge/cpic/` is empty by design and the engine
answers "no guideline" for every drug, so nothing is being redistributed.

## ECRI / ISMP Tall Man lettering — permission NOT obtained

- **Status: permission not obtained. ISMP-only Tall Man forms are excluded
  from Telesphoros.** Do not ship or merge ISMP Tall Man content until issue
  #247 closes with written permission on file.
- The intended use — displaying ISMP Tall Man drug-name forms from public
  sources and in the product browser — has no confirmed licence. ECRI's terms
  of service reserve copyright, and no grant establishing that redistribution
  scope has been found. "No response is not permission."
- Founder decision (2026-11-01, issue #247): defer ISMP integration until an
  official email response is received and reviewed.
- The only ECRI contact verified so far is a general routing contact, not a
  confirmed permissions officer: `clientservices@ecri.org`, +1 610.825.6000
  (United States), from the official ECRI Contact Us page, checked 2026-11-01
  (`docs/design/plans/medication-followups.md`, "Permission request"). A
  permission request using that channel is drafted, not sent. Verify the
  authority of whoever answers before accepting any licence.
- Until permission is granted, the medication display stays FDA-only (see
  above).

## What this file does not cover

- Open-source software dependencies (npm packages, Actions, Terraform
  providers) are pinned in `pnpm-lock.yaml` and `.github/workflows/`; their
  licences are not listed here. If a consolidated dependency-licence list is
  wanted, generate it from the lockfile — do not hand-maintain one.
- Sub-package `license` fields (`apps/*/package.json`,
  `packages/*/package.json`) were not verified in the Dec 8 audit. They should
  all read `UNLICENSED` to match the root `LICENSE`; check and correct them
  before this file is treated as complete.
