# UI polish slice 1: operational motion, perceived speed, and pointer ergonomics

Date: 2026-11-30

First of four founder-approved UI slices, tightening operational motion, tactile feedback, and pointer performance while keeping the brand
contract (`check:brand`) and entry bundle budget unchanged:
- **Operational motion tokens (`tokens.css`):** added `--ease-ui-out` (`cubic-bezier(0.23, 1, 0.32, 1)`), `--ease-ui-in-out`, and sub-300ms
  durations (`--duration-press`, `--duration-tooltip`, `--duration-popover`, `--duration-drawer`, `--duration-spinner`). No locked color,
  font, or control-size token changed.
- **Tactile controls & perceived speed (`index.css`, `Button.tsx`, `Spinner.tsx`):** enabled buttons press to `scale(0.97)` on `:active`,
  `Spinner` rotates at `650ms`, and `.skeleton` shimmer sweeps via GPU-composited `transform: translateX(...)` on `::after` instead of
  animating `background-position`.
- **Shared tooltip skip-delay (`Tooltip.tsx`, `tooltip.css`):** mounted tooltips coordinate one shared 300ms skip-delay window and single
  active tooltip inside the lazy `Tooltip` chunk (zero entry-bundle increase), so the first hover waits 250ms and adjacent controls open at
  0ms with side-aware `transform-origin` and `scale(0.96)`.
- **Drawers, popovers & hover guards (`ContextDrawer.tsx`, `workspace.css`, `landing.css`, `landing-motion.css`):** transform-only enter
  transitions keep text at full opacity for immediate contrast checks; read-only drawers (`HelpPanel`, `GenomicGlossary`, `ReportsPage`,
  `PastReports`) opt into backdrop-click dismissal (ignoring text-selection drags from inside), while settings/consent drawers stay
  explicit. Hover lifts sit behind `@media (hover: hover) and (pointer: fine)`, `prefers-reduced-motion` cuts spatial travel while keeping
  120ms opacity fades on backdrops/tooltips, and landing fragments replace `scale(0)`/`scale(0.6)` with `scale(0.95)`.
- **Sidebar drag ergonomics (`WorkspaceSidebar.tsx`):** drag resize locks to the active `pointerId` and updates `--size-sidebar` directly
  on the DOM during pointer moves, committing React state and storage once on release.

No clinical logic, backend route, migration, dependency, or Spanish content changed.
