# Genomic profile contrast check waits for color changes

Date: 2026-12-19

The browser checks in `genomic-profile.spec.ts` now wait for finite color changes to finish before measuring contrast, as the medication tests already do. A tab that was just left fades for 120 ms; its text and background nearly match halfway through, while the colors before and after both pass WCAG AA.

On 2026-12-19 the mobile check failed once with `color-contrast (1)`, about 42 ms after a tab click. The trace does not name the element, so the cause is inferred from that timing and the colors. The accessibility rules checked are unchanged, and no application code changed. Synthetic data only; no deployment or clinical-use approval.
