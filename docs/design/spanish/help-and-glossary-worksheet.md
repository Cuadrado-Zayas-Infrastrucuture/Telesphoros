# Spanish Authoring Worksheet — Help Articles & Genomic Glossary

Date: 2026-11-30

Per `specs/050` (R7, R8) and `packages/help-content/src/help.ts`, **Spanish clinical and product-help prose is authored by the founders and never machine-translated**. Every `signed` entry requires at least two named pharmacists and a review date in `signedBy`.

UI Slice 3 wired `HelpPanel`, `HelpAnswer`, and `GenomicGlossary` to `useAppLanguage()` so that as soon as founder-authored entries are added to `packages/help-content/src/help.es.json` (and future `glossary.es.json`), they render automatically in Spanish while untranslated entries fall back cleanly to English with `lang="en"`.

## Help Articles (`packages/help-content/src/help.es.json`)

| Article ID | English Title | Target Screens | Roles | Status |
| --- | --- | --- | --- | --- |
| `what-help-answers` | What AI assistance can and cannot answer | all | all | Pending founder Spanish |
| `how-answers-are-checked` | How AI assistance checks what it writes | all | all | Pending founder Spanish |
| `the-worklist` | What the home page shows | `worklist` | reader, clinician, reviewer | Pending founder Spanish |
| `held-results` | What a held result means | `worklist`, `patient` | reader, clinician, reviewer | Pending founder Spanish |
| `follow-ups` | Follow-ups | `worklist`, `follow-ups`, `patient` | clinician, reviewer | Pending founder Spanish |
| `find-or-add-a-patient` | Finding or adding a patient | `worklist`, `patients`, `new-patient` | reader, clinician, reviewer | Pending founder Spanish |
| `attach-a-report` | Attaching a report | `worklist`, `reports`, `upload` | clinician | Pending founder Spanish |
| `the-genomic-profile` | The genomic profile | `patient` | reader, clinician, reviewer | Pending founder Spanish |
| `phenoconversion-notice` | When another medication can change a gene's effect | `patient` | reader, clinician, reviewer | Pending founder Spanish |
| `checking-a-drug` | Checking a drug before prescribing | `patient` | reader, clinician, reviewer | Pending founder Spanish |
| `recording-a-decision` | Recording a decision | `patient` | reader, clinician, reviewer | Pending founder Spanish |
| `roles` | What each role can do | all | all | Pending founder Spanish |
| `synthetic-data-only` | Synthetic data only | all | all | Pending founder Spanish |
| `words-used-here` | The words used on the screens | `worklist`, `patient` | reader, clinician, reviewer | Pending founder Spanish |
| `policies` | Where the policies are | all | all | Pending founder Spanish |
| `your-settings` | Your settings | `settings` | all | Pending founder Spanish |
| `the-usage-page` | What the usage page counts | `usage` | admin | Pending founder Spanish |

Also author `refusal` in `help.es.json` (fixed sentence shown when a question is about a specific patient).

## Genomic Glossary (`packages/help-content/src/glossary.en.json` → future `glossary.es.json`)

| Glossary ID | English Term | Status |
| --- | --- | --- |
| `cpic` | CPIC | Pending founder Spanish |
| `phenotype` | Phenotype | Pending founder Spanish |
| `diplotype` | Diplotype | Pending founder Spanish |
| `star-allele` | Star allele | Pending founder Spanish |
| `activity-score` | Activity score | Pending founder Spanish |
| `normal-metabolizer` | Normal Metabolizer | Pending founder Spanish |
| `intermediate-metabolizer` | Intermediate Metabolizer | Pending founder Spanish |
| `poor-metabolizer` | Poor Metabolizer | Pending founder Spanish |
| `rapid-metabolizer` | Rapid Metabolizer | Pending founder Spanish |
| `ultrarapid-metabolizer` | Ultrarapid Metabolizer | Pending founder Spanish |
| `normal-function` | Normal Function | Pending founder Spanish |
| `decreased-function` | Decreased Function | Pending founder Spanish |
| `poor-function` | Poor Function | Pending founder Spanish |
| `increased-function` | Increased Function | Pending founder Spanish |
| `guidance-to-review` | Recommendation | Pending founder Spanish |
| `held` | On hold: needs review | Pending founder Spanish |
| `no-guideline-loaded` | No guideline for this drug | Pending founder Spanish |
| `no-recommendation` | The guideline gives no recommendation for this case | Pending founder Spanish |
| `not-tested` | Not tested | Pending founder Spanish |
| `phenoconversion` | Phenoconversion | Pending founder Spanish |
