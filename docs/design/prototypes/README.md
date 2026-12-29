# Telesphoros design archive

These 26 offline sketches document design decisions. Use a separate browser profile and synthetic answers only. They have no authentication, clinical authorization, live AI, messaging or scheduling service. Some revisions store demo chat history and preferences in browser storage. Clinical check-ins use page memory.

**For internal design review only.** The Spanish in V25 and V26 is an AI-authored draft. It has no pharmacist signatures. The language, clinical and accessibility reviews required for product use are outstanding. See the [clinical review boundary](../../clinical-validation/offline-design-archive.md).

## Build from the repository root

Use the repository's pinned Node and pnpm versions. Install the two extra prototype packages separately from the application workspace. The lockfile omits peer installations because the builder resolves React and icons from the existing frontend.

```sh
pnpm install --frozen-lockfile
cd docs/design/prototypes
npm ci --ignore-scripts --legacy-peer-deps --no-audit --no-fund
node build.cjs
```

Open `docs/design/prototypes/dist/index.html` locally. The generated pages are self-contained, with embedded styles, fonts, icons and license notices. The gallery and comparison need their sibling HTML files. External evidence links require connectivity if opened. Keep generated files out of commits.

## Try the workflow

1. Open the SMS preview. Select English or Spanish, follow the sample link and complete the check-in. The final button returns to the clinician review in the same tab.
2. For the patient-only experience open `dist/Patient-V26.html`. Add `#es` to start in Spanish. This file contains no clinician route. Nothing transfers between the standalone and clinician demos.
3. For the complete path, open `dist/Telesphoros-V26.html#plan`. Review the example, save it, open the follow-up and choose **Preview SMS & check-in**. Review the submitted answers and compare them with the clinician's recorded assessment.
4. Use **Compare** on the index to switch either panel between any two revisions. Begin with the V25 care plan and V26 check-in.

| Versions | Design focus |
| --- | --- |
| V1–V4 | Workspace, guided review, follow-ups, simulated assistance |
| V5–V10 | Chat, model choice, sizing, preferences, history and pins |
| V11–V15 | Typography, patient identity and density |
| V16–V20 | Medication review, administration, outcome capture and cohorts |
| V21–V24 | Work queue, intake, verification and prescribing checklist |
| V25–V26 | Documentation, handout, reminders and patient reporting |

## Verify

Run from this directory after the build. Browser tests use Playwright Chromium and the print tests use Poppler's `pdfinfo` and `pdftotext`. Set `CHROMIUM_PATH` for an existing local Chromium executable or install the browser with `pnpm --dir ../../../apps/frontend exec playwright install chromium`.

```sh
node tests/all.cjs
```

The tests exercise index links at phone and desktop widths, version switching, clinical holds, bilingual print isolation, conditional questions, response preservation and clinician review. Screenshots and test PDFs use synthetic examples and stay under the ignored output directory.

## Source layout

`versions/v01` is the baseline. Each subsequent folder contains only added or changed files. The builder applies these in numeric order, so a revision inherits files from earlier revisions. It reads the checkout's brand assets and synthetic guideline fixtures. The generated files can differ from the original local bundles when the shared assets change. Edit the versioned files, then rebuild. The `.work` directory is generated.

Chat components adapt Prompt Kit under its [MIT license](prompt-kit-LICENSE.md). Prototype charts use @bklit/ui. The application build, production endpoints and workspace lockfile are independent of this archive.
