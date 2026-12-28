# The patient page has four tabs and one medicine list

Date: 2026-12-22

The patient page was one long column with a bar of shortcuts, a line of counts and a second row of tabs inside it. It now has four tabs under the patient's name: **Medications**, **Genes**, **Lab** and **History** (spec 066, slice S2).

- **Medications:** a list grouped by outcome, beside the one open medicine. Holds, disagreeing reports, medicines that can change a gene's effect and changed guidelines show on the list before anything is opened. On a phone, the list comes first, then the medicine.
- **New at the end of the list:** results for drugs that are not on the medication list, and reports held as a whole, each linking to its stored result.
- **One Export menu** holds the prescriber summary, the wallet card and the handover.
- **Above the tabs:** a line appears when a follow-up is overdue, or when the follow-ups could not be read.
- **Old links still work.** Each opens its tab and its section, also after signing in. Changing tab keeps an unsaved form.
- **Fixed on the way:** a link to a result past the first ten evaluations opened another drug's result. It now finds the right one, or says that it is not there.
- **Unchanged:** the API, the clinical logic, who may do what, and the signed wording. "Record a decision" still opens the form in History until slice S3.
- **Open:** the list's new words are drafts that wait for a founder's signature. See `LIST_WORDS` in `apps/frontend/src/lib/genomicProfileWords.ts`, the [as-built notes](../../specs/066-clinician-workspace/spec.md) (5.4) and the [verification record](../verification/patient-page-tabs.md).
