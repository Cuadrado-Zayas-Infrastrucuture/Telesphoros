# fhir-utils can read YAML in tests

Date: 2026-12-19

`packages/fhir-utils` takes `js-yaml` ^4.3.2 and its type definitions as development dependencies. The interoperability mapping files planned next are YAML, and a contract test will read them. Version 4.3.2 was already in the lockfile through the coverage tooling, so only `@types/js-yaml` 4.0.9 is new.

Nothing imports it yet, and the published package still has no file access. No application code changed. Synthetic data only; no deployment or clinical-use approval.
