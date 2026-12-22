# The draft check runs both sensor sets (spec 065 amended)

Date: 2026-12-21

`POST /patients/:id/pgx-ai-context/verify-draft` ran only `P1`–`P5` and could answer `passed: true` for a draft that named the wrong drug, called a drug safe, gave the wrong phenotype, reversed the guideline or invented a dose. It now also runs `S1`–`S6` (spec 003) against the one shown result for the drug.

- **Contract change:** the body takes optional labelled `statements`. Without them, without `rxcui`, or when the result cannot be checked, the answer is `passed: false` with a reason in `holdReasons`. The `P1`–`P5` holds are still reported. `sensorsEvaluated` and `holds` may name `S1`–`S6`. No screen or client in this repository calls the endpoint.
- **Spec 065 is corrected:** spec 059 is the only definition of `P1`–`P5`.
- **Tests:** the five sentences are permanent cases in `apps/ai-service` and `apps/backend`.
- **Unchanged:** the clinical hold, the sensors themselves, the database and every model path. No model is called.
- **Open:** a draft for a patient with a phenoconversion notice is held if it states the phenotype, because `P3` and `S2`/`S3` ask for opposite things.
