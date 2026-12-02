# Help's model: the plan for the chosen model (C4a2, plan only)
Date: 2026-12-02

The founder ran check 1 of the C4 plan. Every Anthropic model in `us-east-2` is offered only through an inference profile, so Help's model is
called through a `us.*` geographic profile that routes to `us-east-1`, `us-east-2` or `us-west-2`. The founder chose the newest Haiku-class
model (C4a2-D1), recorded the FR-016 allowlist entry for its profile with all three regions allowed and covered (C4a2-D2), and chose to turn
its thinking off (C4a2-D3). `specs/053-help-chat/plan-slice-c4a2.md` plans the one PR that lets the merged adapter take that model: an
undated Anthropic id in the pinned-id rule, no temperature, one fixed thinking field, and the entry as data. It also amends C4d's IAM
permission for a profile. Plan only: no code, test, Terraform or AWS change.
