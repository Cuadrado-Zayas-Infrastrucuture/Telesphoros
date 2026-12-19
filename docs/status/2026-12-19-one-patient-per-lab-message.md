# One laboratory message is one patient, one order and one report

Date: 2026-12-19

Both result readers (FHIR and HL7 v2) could accept a message that mixed patients or orders, and file results under the wrong one. They now
hold, with the existing hold reasons, when:

- an HL7 v2 message names two patients or is two messages joined together (no result is stored), or holds two orders;
- a FHIR payload has two reports or two orders, or an observation, panel or document of another patient;
- a FHIR report or panel lists a result without a reference;
- a gene name in words differs from the gene id, so a CYP2C19 result is never filed under CYP2D6;
- the notes name two genome versions, or the assay method was withdrawn.

A laboratory that sends several patients or orders in one message is held until it sends them separately. A genome version named only in the
FHIR report note is now read. Stored receipts and the schema do not change. Synthetic data only.
