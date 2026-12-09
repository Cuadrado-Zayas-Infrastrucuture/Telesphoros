# Partner Outreach Briefs (Thermo Fisher & Illumina) & Synthetic GeT-RM Fixture Pack

Date: 2026-12-08

## Summary

Added ready-to-send Wave 1 (Thermo Fisher) and Wave 2 (Illumina) technical & commercial partner briefs alongside a machine-readable synthetic Coriell GeT-RM concordance fixture pack verified by `evaluateGetRmConcordance`.

- **Partner Briefs (`docs/design/partner-outreach-thermo-fisher.md`, `docs/design/partner-outreach-illumina.md`):** Documented BD consumable/enterprise value propositions, exact Bioinformatics/R&D technical asks (signed GRCh38 manifests, AlleleTyper/CopyCaller & DRAGEN schema stability, GeT-RM validation outputs), FDA 2026 Criterion 1 firewalls, and 60-day joint pilot milestones.
- **Synthetic GeT-RM Fixture Pack (`packages/fhir-utils/test/fixtures/getrm-synthetic-concordance-pack.json`):** Added 8 synthetic pharmacogene consensus archetypes (*CYP2D6* `*36+*10`, `*68+*4`, `*5`, `*1x2/*4`, *CYP2C19* `*2/*17`, *CYP2C9* `*1/*8`, *SLCO1B1* `*5/*15`, *DPYD* `c.1905+1G>A`) with simulated Illumina DRAGEN and Thermo Fisher 3-probe OpenArray observations.
- **Verification (`packages/fhir-utils/test/partner-concordance.test.ts`):** Added regression test validating `partnerReadinessGate === 'PASS'` across the full fixture pack for both partner platforms.
