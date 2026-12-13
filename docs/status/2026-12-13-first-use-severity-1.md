# Clinician first-use review — severity-1 fixes (F1–F4)

Date: 2026-12-13

## Summary

The first-use journey review found a non-expert clinician could read the product but not complete the first journey. This slice fixes its four severity-1 findings. Jan decided F2 on 2026-12-13: enable decisions in the synthetic staging environment so the journey completes. The F1 landing sentence goes in as drafted and awaits Jan's sign-off or edit at merge review, since the clinical claim needs founder sign-off.

- **F2, decisions on in staging (frontend only):** the API already opens clinician decisions under `SYNTHETIC_ASSESSMENT=enabled` (2026-12-06); only the frontend hid them in the synthetic staging build. `ResultsList`, `GenomicDecisionControl`, `PatientAtAGlance`, `PatientTimeline` and `HandoverExportPanel` no longer treat synthetic staging as decisions-off, and the now-dead off-state plumbing (`DECISION_WORDS.off`, the timeline's `decisionsOff`, the handover's `off` decision kind, the `decisions` props) is removed. Every synthetic/intent-only label stays ("Stored synthetic results. Clinical use is not approved. Decisions below document intent only." and the synthetic banner). Render-event recording still needs the report pipeline and stays unmounted in synthetic staging. Follow-up recording still needs `FOLLOWUP_WRITES=enabled` on the staging API, which no Terraform variable sets yet; until then the follow-up step says recording is paused, honestly.
- **F1, landing contradiction:** hero copy, "Where we are today" and the "Does Telesphoros recommend a medication?" answer now say one consistent thing, built on the drafted sentence. The Spanish rows are marked for the founders' rewrite; nothing was machine translated.
- **F3, empty drug check:** the empty state is now a task with a link to the Medications section, and checklist step 3 reads "Record medications, then check them" instead of naming a "Run a drug check" button that does not exist.
- **F4, after upload:** the upload page's sidebar and the post-upload screen carry a short "What happens next" block — second-person patient-link confirmation (the patient page shows "waiting for review" until then), then evaluation, then results on the patient page.

No clinical logic changed; no clinical wording changed beyond the F1 sentence flagged above.
