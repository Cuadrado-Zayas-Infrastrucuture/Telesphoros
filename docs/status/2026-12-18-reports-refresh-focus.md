# Reports Refresh keeps keyboard focus

Date: 2026-12-18

Refresh on the Reports page is marked `aria-disabled` while it loads, with a click guard, as it was before friendliness batch 2 (2026-12-08). That batch made it natively `disabled`; a browser drops focus from a button that becomes disabled, so keyboard and screen-reader users lost their place on every refresh.

The nightly `e2e-storage` suite caught this and failed every night from 2026-12-10: 2 failures on the lost focus, 12 waiting for the `aria-disabled` state. Pull requests do not run that suite. The unit test that required `disabled` now requires the restored behaviour. Synthetic data only; no deployment or clinical-use approval.
