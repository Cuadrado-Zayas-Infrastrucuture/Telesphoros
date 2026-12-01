# Remove empty scaffold directories and redundant .gitkeep files

Date: 2026-12-01

Removed unused empty `.gitkeep` scaffolds outside `knowledge/` (`ml/`, `infrastructure/k8s`, `infrastructure/monitoring`, `packages/fhir-utils`, `tests/e2e`, `data/sample-reports/structured`) and redundant `.gitkeep` placeholders in non-empty directories (`.github/workflows`, `apps/ai-service/test`, `docs/clinical-validation`, `scripts`).

Per `docs/adr/0001-repository-layout.md`, updated `CONTRIBUTING.md` and `.specify/memory/constitution.md` so Python lives only under `sidecars/`, and updated `AGENTS.md`, `README.md`, and `packages/README.md` to match the cleaned layout.
