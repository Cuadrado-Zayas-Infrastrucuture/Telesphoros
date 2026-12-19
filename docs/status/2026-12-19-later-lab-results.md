# A later laboratory result no longer replaces an earlier one silently

Date: 2026-12-19

Any later message for an order was accepted as `ready`: an older result after its correction, a different result still marked final, or a
result for a cancelled order. A resend moved the result time, and a late result changed from `breached` to `met`.

Now an identical resend returns the original receipt, and a newer correction is accepted. A different result that is not marked as a
correction, an older correction, and a result for a cancelled or failed order are held. The time of the first result never moves, and a late
result stays late. Messages for one order are decided one at a time.

No migration, stored receipt or screen changes. Blocking work that rests on a corrected result needs the receipt-to-review handoff, which is
not built yet. Synthetic data only.
