# Offline design archive review boundary

The [design archive](../design/prototypes/README.md) contains synthetic interface examples, including historical iterations. It has no authority to make clinical decisions, accept real patient data, order treatment, contact emergency services or send a message. No production clinical rules or signed catalogs change.

V23–V26 simulate source verification, option checks, a decision note and follow-up. The examples reference [CPIC clopidogrel guidance](https://pubmed.ncbi.nlm.nih.gov/35034351/), [CPIC statin guidance](https://pubmed.ncbi.nlm.nih.gov/35152405/), specific DailyMed labels in the option cards and MedlinePlus emergency guidance in [English](https://medlineplus.gov/ency/article/001927.htm) and [Spanish](https://medlineplus.gov/spanish/ency/article/001927.htm). The shortlist, date choices, symptom questions and emergency screen are incomplete clinical examples. No patient should rely on them.

The local checks cover synthetic examples of blocked choices, changed answers, emergency stops, missing measurements, units, zero scores and separate patient and clinician responses. They cannot validate the clinical content, translation quality or real-world response times.

Before any patient-facing use, require independent clinical review, founder-authored Spanish and named, dated pharmacist sign-off for clinical strings under spec 050 R7 and R8. The draft Spanish in V25 and V26 has none of those approvals. It must stay out of the product and any patient communication.
