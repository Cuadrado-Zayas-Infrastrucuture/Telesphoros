# UI polish slice 2: patient chart scannability and zero-animation Command Bar

Date: 2026-11-30

Second of four founder-approved UI slices, improving pharmacist and prescriber workflow speed and long-list readability while keeping
strict role boundaries, clinical safety wording, and the entry bundle budget intact:
- **Sticky patient orientation strip (`PatientStickyBar.tsx`, `PatientPage.tsx`, `workspace.css`):** adds a compact sticky bar showing the
  patient's synthetic label (`slashed-zero`) and role-aware in-page jump links (*Profile*, *Check drug*, *Demographics*, *Medications*,
  *Results*, *Follow-ups*) with `scroll-margin-top` clearance. Readers and identity-held states never receive links to hidden sections.
- **20-medication scannability (`GenomicProfileBody.tsx`, `GenomicCheckRow.tsx`):** adds status filter pills with live counts (*All*,
  *Guidance to review*, *Held*, *Other*) above checked medications and renders `no-recommendation` and `no-guideline-loaded` rows in a
  compact scannable layout while preserving all safety wording (`"This does not mean it is safe."`) and keeping *Guidance to review* and
  *Held* cards visually prominent.
- **Zero-animation `⌘K` / `Ctrl+K` Command Bar (`CommandBar.tsx`, `CommandBarButton.tsx`, `helpEvents.ts`, `HelpButton.tsx`,
  `HelpPanel.tsx`):** adds an instant-open (no enter/exit transition) keyboard command bar loaded lazily on first use. Provides
  role-filtered navigation actions, live synthetic patient jump via existing `usePatientSearch` (clinical read roles only), and direct Help
  article jump into `HelpPanel`. Refuses clinical patient questions via `isPatientQuestion` without answering them.

No backend route, database migration, clinical logic, dependency, or Spanish content changed.
