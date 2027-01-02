# Treatment episodes and longitudinal outcomes UI (V28.3 Slice 2)
Date: 2027-01-02

Added the clinician UI, clinic cohort outcome summary, and Playwright real-storage E2E for treatment episodes and structured longitudinal outcomes:

- **Patient chart (`TreatmentEpisodesSection` on History tab):** Scannable treatment episode list linked to recorded medications, append-only episode creation/update forms (dose/UCUM, route, frequency, PGx-guided, optional indication and note), expandable structured observations (`baseline`, `follow-up`, `adverse-event`, `discontinuation` with starter instruments, UCUM units, optional custom coding, CTCAE severity grade, adherence), version history, idempotent `requestId` retry, and environment pause / role gating (clinician writes, reviewer reads).
- **Clinic cohort summary (`TreatmentEpisodeSummaryPanel` on Follow-ups page):** Collapsible summary beside follow-up responses showing explicit distinct patient and episode denominators, PGx-guided counts, paired baseline + follow-up counts, adverse event / severe counts, status breakdown, and 1-vote-per-episode latest outcomes.
- **Local synthetic launchers & Playwright storage profile:** Wired `TREATMENT_EPISODE_WRITES=enabled` in `scripts/local-storage/services.cjs`, `scripts/session/start.cjs`, and `apps/frontend/playwright.config.ts` (`storage` profile), documented in `.env.example` and `README.md`, while keeping the default `disabled` and production-gated unless `SYNTHETIC_ASSESSMENT=enabled`.
- **Nightly `e2e-storage` stability fix:** Polled post-resize layout assertions in `apps/frontend/storage-e2e/patient-medications-density.spec.ts` so resizing `desktop-1280` down to `390px` waits for `PatientTabs`'s `ResizeObserver` rail collapse before measuring row height.
