# A withdrawn lab result inside a final report is held

Date: 2026-12-19

Both laboratory result readers in `packages/fhir-utils` checked the status of the report but not of each result in it. A gene result marked cancelled, entered in error or preliminary inside a final report came back `ready`, which can move the lab order to `resulted`. Reproduced in the sandbox on 2026-12-19 in FHIR and HL7 v2.

Now the message holds with `unsupported-report-status`, and the hold names the result. In FHIR this also covers the panel above the results. In HL7 v2 a later final segment no longer hides a withdrawn one, and an empty OBX-11 takes the status of the report. The stored format and existing receipts do not change. Synthetic data only; no deployment or clinical-use approval.
