# Help: a test that signing out ends the conversation

Date: 2026-12-22

Help empties its conversation when the person signs out, so nothing carries over to the next account in the same tab. The plan for the page asked for
a test of this ([plan-slice-c1b.md](../../specs/053-help-chat/plan-slice-c1b.md), section 6), but none was written: with the line that does it removed, all
1,401 frontend unit tests still passed.

`src/app/aiAssistance.test.tsx` now asks a question, signs out from the account menu, signs in again and finds no earlier conversation. It uses the app's
own sign-in and sign-out code, with a fake identity client and API. Breakage C1-6 removes the line; in a sealed job the new test caught it, and was the
only one in its file to fail. The [catalogue](../verification/breakages.md) now holds 82 entries.

No product code, API, migration or Terraform change.
