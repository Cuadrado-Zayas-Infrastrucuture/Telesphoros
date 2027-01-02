# V28.3 Slice 1: Treatment episodes and structured longitudinal outcomes

Date: 2027-01-02

## Summary

Added the foundational database schema, ledger integration, shared contracts, and PostgreSQL HTTP API for **Treatment Episodes & Structured Longitudinal Outcome Observations** (V28.3 Slice 1), aligned with [ADR 0003](../adr/0003-data-and-serialization-formats.md):

- **Database migration (`0089_treatment_episodes_and_outcomes.{up,down}.sql`, `compat: breaking`)**: Created append-only, `FORCE RLS`, ledger-chained `treatment_episodes` (`treatment-episode`) and `treatment_observations` (`treatment-observation`) tables with typed SQL columns for dosing (`dose_value`, `dose_unit_ucum`, `route`, `frequency`), coded indications (`ICD-10-CM`, `SNOMED-CT`, `LOCAL`), episode status/dates/discontinuation reasons, PGx guidance linkage (`medication_id`, optional `evaluation_id`/`decision_id`), starter measurement instruments (`PHQ-9`, `GAD-7`, `NRS-pain`, `INR`, `BP-systolic`, `BP-diastolic`, `CTCAE-v5`, `custom-coded`), typed numeric scores with UCUM units, and CTCAE `1`–`5` severity grades.
- **Safety, governance, and audit controls**: Triggers enforce bound active clinician membership (`membership_assert_current`), human-only actors (`created_by !~ '^system:'`), merged-chart write refusal (`patient_merged_into`), sequential episode versioning, non-future and post-baseline observation dates, optional redactable `event_notes`, and non-superuser `FORCE RLS` down-migration guards. Secondary-use eligibility (`use_eligibility`) remains fail-closed.
- **API & explicit cohort summary**: Added `GET /api/v1/treatment-episodes/availability`, `GET /api/v1/treatment-episodes/summary` (explicit `distinctPatients` and `distinctEpisodes` denominators, paired baseline+follow-up counts, and one-vote-per-episode latest outcome counts), `GET/POST /api/v1/patients/:id/treatment-episodes` (with optional `scope=group` merged-chart read), and `GET/POST /api/v1/patients/:id/treatment-episodes/:episodeId/observations`. Writes are paused by default behind `TREATMENT_EPISODE_WRITES=enabled` (refused in production outside `SYNTHETIC_ASSESSMENT=enabled`).

Synthetic data only. No clinician UI changes, secondary-use unlock, or deployment included in Slice 1.
