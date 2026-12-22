# A simpler Home, a shorter side menu, and a search of every patient

Date: 2026-12-22

Step 1 of the redesign in [spec 066](../../specs/066-clinician-workspace/spec.md) section 9.1. Screens only: no API, migration, permission, clinical rule or signed wording changes.

- **Home:** "What needs you today" starts with the patient search, then follow-ups, held results, updated guidelines and lab orders. Each line is one link that says who and what to do. An empty section takes one quiet line.
- **Search:** typing on Home and on Patients searches every patient after a short pause. On Home, a whole code and Enter opens that patient; part of a code never does.
- **Side menu:** Home, Patients, Lab orders, Reports and Help, plus Review, Usage and Operations by role. Attach a report opens from Home and Reports, follow-ups from Home, and Quick jump from the account menu or its keys.
- **Reports:** newest first. An unfinished upload is removed from its details here, because the Recents list is gone.
- **Changed decisions:** CW-D6 was built before S2, and the CW-D7 sessions run after the redesign.
- **Open:** Home has no list of results that still need a decision, and says so. Steps 2 and 3 are not approved to start. See the [verification record](../verification/simple-home-and-menu.md).
