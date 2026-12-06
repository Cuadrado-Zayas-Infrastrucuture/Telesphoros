# PGx lab order TAT sweep worker, ingestion-to-report bridge, and Lab Ops worklist queue (MVP Slice 3)
Date: 2026-12-06

Closed the pharmacogenomics lab operations and turnaround-time (TAT) loop across backend, worker, PostgreSQL, and frontend:

- Added migration `0081_lab_orders_tat_sweep` (`linked_report_id`, `tat_breached_at`, `lab_orders_tat_sweep`, `job_lab_orders_tat_sweep`, and a 5-minute `job_schedules` row for `lab-orders.tat-sweep`).
- Registered `labOrdersTatSweep` (`lab-orders.tat-sweep`) in `@telesphoros/jobs` (`PRODUCTION_JOBS`) and `apps/worker` (`PgJobData.sweepLabOrderTat` + `labOrdersTatSweepJob`).
- Updated `LabOrdersService` (`apps/backend/src/lab-orders/lab-orders.service.ts`) to reject unmatched/orphan FHIR/HL7 receipts (`409 unlinked-lab-order`), bridge `ready` receipts to unverified `'structured'` records in `ReportsRepository` (`linkedReportId`), compute `slaRemainingHours` / `slaStatus`, and expose `GET /api/v1/lab-orders` + `/:id` to `clinician` and `reviewer` roles.
- Added `HomeLabOrders` (`Lab turnaround queue`) on `WorklistPage.tsx` prioritizing breached and at-risk lab orders for clinicians and reviewers.
