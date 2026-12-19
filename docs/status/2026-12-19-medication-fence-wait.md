# Medication fence test waits for the drug list

Date: 2026-12-19

The `medication-fence` browser test now waits for hydrALAZINE to be listed before choosing it. Drug suggestions have come from the server since 2026-12-09, so the test pressed Enter before any were shown, chose no drug, and the form correctly refused to save. No application code changed.

The failure was hidden: `e2e:storage` runs this test only after the storage suite passes, and that suite was failing for another reason (see `2026-12-18-reports-refresh-focus.md`). Synthetic data only; no deployment or clinical-use approval.
