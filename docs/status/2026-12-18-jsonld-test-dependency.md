# `jsonld` added to `apps/ai-service` for tests

Date: 2026-12-18

`jsonld` 9 (BSD-3-Clause), the JSON-LD processor for JavaScript, is now a development dependency of `apps/ai-service`. Nothing uses it yet. The next change to the AI context envelope will use it in a test, to prove that a standard processor can expand the envelope without losing a field. It is not a runtime dependency.
