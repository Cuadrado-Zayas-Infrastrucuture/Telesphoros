# Help's model: a glossary entry is citable (C4a5)
Date: 2026-12-02

The live run showed the model citing glossary entries, which the citation checks did not accept, so answers about a term were always withheld.
The prompt now names each glossary entry by a citation id of its own (`word-<id>`), the checks accept a sent, signed entry exactly as they
accept an article (HC1 on its text, HC2 on being sent and signed), and the AI assistance page lists a cited entry by its term and signed line.
No article id may start with the prefix, and a test holds it. The gate's pinned digests do not change. Plan and decisions:
`specs/053-help-chat/plan-slice-c4a5.md`, approved by the founder with the code in one PR.
