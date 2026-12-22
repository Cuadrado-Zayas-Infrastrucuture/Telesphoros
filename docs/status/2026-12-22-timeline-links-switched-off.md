# The patient timeline no longer reports switched-off report links as a failure

Date: 2026-12-22

The timeline reads each report's patient link from a lab-report pipeline route. Where the pipeline is off (`pnpm demo:session`, and staging), that route answers 503 `PIPELINE_DISABLED`, and every patient with a report showed "Timeline: report links could not be loaded." with a Retry button that could not help.

- **Now:** that one answer means "off", as it already does on Home and in the review queue. The links are left out, with no error and no Retry. Any other error still names the links as failed.
- **Left out with it:** the row "Report confirmed as this patient's". In the synthetic assessment such a confirmation can exist, but this route cannot read it, so the timeline does not say that it is missing. A line that says so would be new wording for a pharmacist to approve.
- **Unchanged:** the API, the timeline's words and its other sources.
