# Fix nightly e2e-storage skeleton shimmer assertion for ::after sweep

Date: 2026-12-01

## What changed
- Updated `apps/frontend/storage-e2e/report-interactions.spec.ts` to assert `skeleton-appear` on `[data-slot="skeleton"]` and `skeleton-shimmer` / `prefers-reduced-motion: reduce` (`display: none`, `background-image: none`) on its `::after` pseudo-element, matching the GPU-composited `.skeleton::after` CSS in `apps/frontend/src/styles/index.css`.
- Resolves the nightly `e2e-storage` failure observed in run `46611694445` (both `mobile-375` and `desktop-1280`).
