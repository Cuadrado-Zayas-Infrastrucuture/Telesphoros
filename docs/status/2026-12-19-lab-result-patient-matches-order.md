# A laboratory result must name the patient of its order

Date: 2026-12-19

The backend matched an incoming result to its order by order number only. A result for another patient, sent with the wrong order number,
would have marked the order as resulted and linked a report to the order's patient.

It now compares the patient id in the message with the one sent in the order. If they differ, the result is held, the order stays open, no
report is created, and the receipt keeps none of the other patient's results. The laboratory must therefore return the patient id from the
order, in HL7 PID-3 or as the FHIR subject.

No migration, stored receipt or screen changes. Synthetic data only.
