# Help's model: the adapter reads a fenced reply; the live run says why it withheld (C4a3)
Date: 2026-12-02

The founder's first live runs: the pinned model is not yet granted to the account (`AccessDeniedException`), and a stand-in model answered
every question but wrapped its JSON in a Markdown code fence, so the adapter withheld every answer as `INVALID_STRUCTURE`. The Bedrock adapter
now reads JSON inside exactly one fence that wraps the whole reply, and nothing looser; the strict schema and every check still follow. The
founder-only live run prints, on the terminal only, the error's type or the first 300 characters of a withheld reply. Both runs are recorded
in `docs/verification/help-lane-thresholds.md` as not measuring the thresholds. Plan and decisions: `specs/053-help-chat/plan-slice-c4a3.md`,
approved by the founder with the code in one PR. The prompt, limits and gate digests do not change.
