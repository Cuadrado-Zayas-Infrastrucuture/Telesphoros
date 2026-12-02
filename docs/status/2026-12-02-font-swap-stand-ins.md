# Font swap: size-matched stand-ins
Date: 2026-12-02

On a first load over a slow connection the app draws text in Arial until Inter and Poppins arrive, then re-wraps it: on a phone the landing's
hero paragraph moved 39 px, and footers and form rows moved a few pixels on every page. `apps/frontend/src/styles/tokens.css` now gives Arial
the width and line metrics of Inter (body text, and the landing's large semibold headlines) and of Poppins through four `@font-face` rules that
name a local font only. No file is downloaded and no new typeface is shown. The brand gate (`scripts/check-branding.mjs`) still allows exactly
three font files and now also accepts a face named `Inter Fallback`, `Inter Display Fallback` or `Poppins Fallback` that names a local font
and sets `size-adjust`; the pinned font stacks in `scripts/branding-policy.json` name them. Founder decision 2026-12-02.
