# Guided EHR intake and patient workspace

Date: 2027-01-01

The synthetic EHR intake compares identity fields side by side on larger screens and stacks them on phones. A saved link to a merged record still requires verification of both charts. Medication review separates orders requiring confirmation from excluded orders and keeps the source, exclusion reason and prior chart entries available.

The patient header groups identifiers and actions. Tabs and shortcuts use separate visual treatments. The medication list emphasizes the selected row and the review action. History keeps the list and visual views, with the selected event near the date controls on phones.

Identity lookup and order comparison use the shared delayed loading placeholders. Selection feedback and view transitions respect reduced motion. These changes preserve existing write paths, clinical holds, role checks and the isolated SMART pilot. No schema change or deployment.

Home groups work by queue and shows a delayed loading skeleton. Home and the patient roster share a code search field that returns keyboard focus to the field when cleared. The roster keeps search coverage, incomplete records and attention indicators visible.

Structured PGx review shows patient matching, source checks and findings in sequence, with the reported result and review status together. The prescribing checklist shows progress and surfaces patient-specific warnings. It remains advisory and completing it records no decision.

Home now uses a single worklist with queue links beside their headings. Prescribing places the selected alternative's evidence directly under the drug and keeps four short checks visible. “What to check” opens the patient-specific prompts. Verified patient links use a one-line summary with the file reference and reason available on demand. Unverified and stale links keep both identifiers in view. Findings show the laboratory call, uncertainty and actions together.
