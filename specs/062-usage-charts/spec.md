# Feature Specification: Two charts on the Usage page (UCH)

**Feature Branch**: `feat/062-usage-charts` (spec and build; the spec was first written on the local branch `docs/060-usage-charts-spec`)

**Created**: 2026-12-02. Written as spec 060; renumbered to 062 the same day, before the push, because `main` had meanwhile taken 060 (#560) and 061 (#567). The first commit messages on this branch still say 060.

**Status**: Built 2026-12-02 (founder: "Start the build"). Decisions answered by the founder the same day: J1 A, no `motion` ("Yes, no motion"); J2 picture; J3 off; J4 shared; D9 the month table folds away (during the build). Results in [tasks.md](tasks.md).

**Input**: The founder asked on 2026-12-02 to pick Arc UI (uiarc.dev) components for the usage and statistics screens. Chosen that day: Arc's `bar-chart` for reports uploaded per month, and Arc's `sparkline` for the daily trend inside each month card. Kept: the app's own calendar (`UsageCalendarYear`), because Arc's heatmap has no "not counted" day; `components/bklit/FunnelChart`; the month table as the accessible record. Skipped: `animated-counter` and `metric-card` (they roll up from zero and move their neighbours when the digit count changes), `usage-meter` and `gauge` (the product has no plan limit).

This spec replaces spec 011's D3 ("plain numbers… no chart") for the one new line inside each month card, and adds to spec 028's section without changing its grid, key or table. Spec 028 D3 chose "no chart library… no dependency"; J1 below asks whether that still holds.

## What was read

| Item | Where | Read |
| --- | --- | --- |
| Arc source | `kuratlielia/arc-library` at `8302b52ed9dc79ae7ca699b158a98dfdf09656f7` (the repository's `main` on 2026-12-02, and the commit `components/arc/README.md` already pins for the tooltip) | `registry/components/bar-chart/bar-chart.tsx` and `.module.css`, `registry/components/sparkline/sparkline.tsx` and `.module.css`, `registry/motion-tokens.ts`, `registry/foundation.css` (focus rule and tokens), `LICENSE`, `package.json` |
| Arc notes | `https://uiarc.dev/components/bar-chart/markdown`, `…/sparkline/markdown` | 2026-12-02, in the browser |
| The app | `origin/main` at `78b0d3398` | `pages/UsagePage.tsx`, `components/usage/*`, `lib/usage.ts`, `lib/usageDays.ts`, `lib/usageCalendar.ts`, `packages/shared-types/src/usage.ts`, `apps/backend/src/usage/usage.controller.ts`, `apps/frontend/AGENTS.md`, `styles/tokens.css`, `e2e/skeleton.spec.ts`, `e2e/usage.spec.ts`, `scripts/check-branding.mjs`, `docs/ops/agent-policy.md` |

SHA-256 of the four source files at that commit, so the build can confirm it copies what this spec describes:

| File | SHA-256 |
| --- | --- |
| `bar-chart.tsx` | `11d8df441edf3972236d490067b2b32f319db41965832ee2d91a81a3aa477508` |
| `bar-chart.module.css` | `e647e55f0622ff4f8f17d7890a987138d185aadb4bda1dd0ab83b456d48acd1c` |
| `sparkline.tsx` | `553f534c41de1afe589ce43b817d49320a793b24c1d36f434803915ee3f9d295` |
| `sparkline.module.css` | `0b7995379fb5a7955d48ff95871e06494a6092ca028c0c5d43aade2f364d844b` |

Nothing was installed and no code was run for this spec.

## What the source does (at the pinned commit)

**Bar chart.** One series of `{ key, label, axisLabel?, value: number }`. A headline of three lines (a label, a large number, the period), a plot of `height` pixels (176 by default) with gridlines from `scaleFor` (steps of 1, 2, 3 or 5 in four rows or fewer), a 52 px value axis on the right, a 26 px label row below, a dashed average line, and a `role="slider"` layer over the whole plot. Bars fill 58% of their slot and are never wider than 28 px. Slots are counted back from the last bar. It measures its width and its label widths with `ResizeObserver` and drops axis labels that would collide.

**Sparkline.** A `number[]` drawn as a monotone cubic line through every point, with an optional fill, an end dot, and a caption row (label, value, change). The plot itself is the `role="slider"`. Its `width` and `height` props are an aspect ratio, not pixels: the drawing takes the container's width and the height follows (160:52 by default).

**Motion in both.** Everything animated runs on the `motion` package's motion values: 10 imports from it in the bar chart, 8 in the sparkline.

| Motion | Timing in the source | App rule it meets |
| --- | --- | --- |
| Bars grow from zero when 35% of the figure is in view, each after its neighbour | spring, 0.42 s visual duration, stagger up to 0.36 s in total | No draw-in on load; over 300 ms |
| The average line rises and fades in with the bars | spring 0.4 s, 0.12 s delay | Same |
| The sparkline draws left to right when half of it is in view, then the end dot lands | 0.84 s (`0.48 × 1.75`), ease-in-out | Same |
| Headline number rolls digit by digit; its box springs to the new width so the unit beside it glides | 0.24 s per digit, width spring 0.42 s, each digit enters from `blur(4px)` | Numbers never change width; blur is rejected by the brand gate (`check-branding.mjs`, `blurValue`) |
| New data morphs bars, ticks, average and line | springs 0.4 to 0.42 s | Over 300 ms. The Usage page never triggers it: `UsageCalendarLoader` is remounted per year |
| Cursor glides between bars or points | spring 0.26 s | Under 300 ms, but a spring, not `--ease-ui-out` |
| Bar and line colour change | CSS, 160 to 240 ms on Arc's curve | Under 300 ms; needs the app's curve |

Neither component has a prop that turns the entrance off. Only the operating system's reduced-motion setting does.

## Where the source and the published notes disagree

| # | The notes say | The source does | Matters here |
| --- | --- | --- | --- |
| 1 | Sparkline: "`width`: Drawing width in SVG units", "`height`: Drawing height in SVG units" | They only set an aspect ratio. Rendered height is container width × height ÷ width, so a 400 px card gets a 130 px chart | Yes: a fixed height is needed for D7 |
| 2 | Sparkline: "The figure has an aria-label describing the series" | The label is `label: value. change`: the latest value only. No point but the last is available without scrubbing, and there is no table | Yes: D8 |
| 3 | Bar chart accessibility lists the slider and says nothing of focus | `.scrubber` and `.plot` set `outline: none`; the visible focus ring comes only from a global `:focus-visible` rule in `foundation.css`, which this app does not take | Yes: D8 |
| 4 | Bar chart: "Reduced motion shows bars at once and swaps values without movement" | True for movement. Text still cross-fades (0.12 to 0.16 s), gridlines and labels still fade on a range change | Small |
| 5 | Bar chart motion: "Bars grow in with a stagger on first view" | Also the average line and its label, which stay invisible until the figure is in view | Small |
| 6 | Not mentioned | Sparkline scales the line from the data's own minimum to its maximum, not from zero. A month between 40 and 42 a day looks like one between 0 and 42. All-equal data, including all zeros, draws a flat line at half height | Yes: D5 |
| 7 | Not mentioned | Sparkline spreads its points over the full width whatever their number, and has no way to say "no value". Three days of a month fill the same width as 31 | Yes: D5 |
| 8 | Not mentioned | Bar chart with an empty `data` gives the slider `aria-valuenow="0"` under `aria-valuemin="1"`, and the slider stays focusable | Yes: D8 |
| 9 | Not mentioned | Bar chart's headline at rest is the average, labelled "Daily average" by default; "Total" is the label while scrubbing | Yes: J3 |
| 10 | Installation: "Dependencies: motion" | Also needs `@/lib/motion-tokens` and the tokens of `foundation.css` (`--accent`, `--surface`, `--text-*`, `--space-*`, `--duration-*`, `--ease-*`); dark mode is `:global([data-theme="dark"])` in a CSS module | Yes: D3 |

## Decisions for the founder

- **J1, the `motion` dependency (chosen 2026-12-02: A).** The app does not have it (`apps/frontend/package.json`; no `motion`, `framer-motion` or `motion-dom` in `pnpm-lock.yaml`).
  - **A, no `motion` (recommended).** Adapt both components by hand, as `components/arc/Tooltip` and `components/bklit/FunnelChart` were: geometry computed in render, the few remaining transitions in CSS on the app's tokens (D4). No change to `package.json` or `pnpm-lock.yaml`, no sandbox image rebuild, and spec 028 D3 stays true. Reason: after the entrance, the rolling number and the springs over 300 ms are removed to meet the app's rules, `motion` would be left driving a cursor glide and a morph this page never triggers.
  - **B, add `motion`.** Arc tested with `^13.4.0`; the registry's latest on 2026-12-02 is 14.14.0 (MIT). Lockfile effect: `motion` and, through it, `framer-motion`, `motion-dom` and `motion-utils` (four new packages; `tslib` 2.8.1 is already locked). The licences of `motion-dom` and `motion-utils` were not read. The exact entries are known only when the install runs, and that needs the network: the sealed job has none and the host rules deny `pnpm install` to an agent, so the install is a founder step. After it, `job_upload_repo` reports `lockfile: MISMATCH` and the sandbox image must be rebuilt (`~/opensandbox-pilot/images/telesphoros/build.sh <clone> <ref>`, `docs/ops/agent-policy.md`) before any job result counts. On hosted CI the pnpm cache is keyed by the lockfile, so pull requests install cold until the next full run on `main` (`docs/ops/ci-cd.md`). The code lands in the lazy Usage chunk, not the 150 kB entry bundle, as long as nothing else imports it. The entrance is still removed, in the copy itself (D4).
- **J2, the sparkline: a picture with a sentence, or a scrubber (chosen 2026-12-02: picture).** Recommended: not interactive. The day values are one section below, in the calendar, each day named. A month is about 30 points in about 330 px on a phone, 11 px a day under a finger, and two scrubbers add two tab stops to a page that already has the calendar grid and the bar chart. The other choice keeps Arc's slider (D8 says what it then needs).
- **J3, the bar chart's average line: off, or on (chosen 2026-12-02: off).** Arc's resting headline is the average of the bars. Over months it would average a month in progress and an organization's partial first month with full ones. Recommended: no average line and no average headline; the resting line is the year's total, which the calendar summary already states. If on: averaged over complete counted months only, labelled "Monthly average".
- **J4, one scale for the two sparklines, or one each (chosen 2026-12-02: shared).** The two month cards sit side by side and invite comparison. Recommended: both start at zero and share the larger of the two months' busiest days as their top, so a quiet month looks quiet. One each makes every month fill its own height.

## Decisions (settled by this spec; say so if one should change)

- **D1, source and licence.** Copy from the repository at the pinned commit above, not from the live registry (`https://uiarc.dev/r/*.json`) and not with the `shadcn` installer, as the tooltip was. Arc is MIT, © 2026 Elia Kuratli; `components/arc/LICENSE.md` already carries the notice (its text matches the repository's `LICENSE` at that commit) and covers the new files. `components/arc/README.md` gains a section per component: the two source URLs at the commit, the date read, what was kept and every change from upstream, and it moves "charts" out of its "not adopted" table. What is kept from upstream: `scaleFor`, `barPath` and the slot constants (58% fill, 28 px cap, 4 px radius, 12 px top room); `curveFor`, `heightAt` and the round-capped end dot; the slider key maps; `touch-action: pan-y`.
- **D2, files.** One component per file. `components/arc/BarChart.tsx` and `components/arc/Sparkline.tsx` are the adapted primitives and know nothing of usage. `components/usage/UsageMonthBars.tsx` and `components/usage/UsageMonthTrend.tsx` feed them. Data shaping is pure and lives in `lib/usageCharts.ts`, tested without a browser, as `lib/usageCalendar.ts` is.
- **D3, fit to `apps/frontend/AGENTS.md`.**

  | Rule | Upstream | Here |
  | --- | --- | --- |
  | App tokens only; literal colours only in `tokens.css` | Arc tokens through a CSS module; `color-mix` on `--accent` and `--surface` | No CSS module and no `foundation.css`. Bars `--primary`; while a bar is read, the others step back to `--usage-step-3` (changed from `--usage-step-2` by T009's measurement); gridlines and baseline `--divider`; labels `text-muted-foreground`; the line `--primary`, its fill `--usage-step-1`. Both themes come from the tokens, with no `[data-theme]` rule in the components. No new token unless the contrast check in T009 asks for one |
  | No arbitrary Tailwind values | Pixel sizes in CSS | Tailwind scale classes. Sizes with no scale step (the 52 px axis, the plot height) are SVG attributes and constants in the component, not classes |
  | Status as words | Sparkline `tone` (success, warning, danger) colours the line and the change figure | No `tone`, no `change`. One colour. Nothing on this page is a status |
  | 44 px targets, visible focus | Slider layers with `outline: none` | D8 |
  | Tabular numbers | `tabular-nums` on values and ticks | Kept, through the page's existing `tabular-nums` |
  | No blur | Digits enter from `blur(4px)` | The rolling number is removed (D4) |
  | Synthetic stays synthetic | n/a | Counts only, as today. No patient, report or clinician identifier reaches either chart |

- **D4, motion: nothing moves on load.** Both charts are in their final state in the first frame that shows data: bars at full height, the line and its dot complete. How:
  - Under J1-A: there is no `useInView`, no motion value and no entrance code. Bar paths and the line's points are computed in render from the data and the measured width.
  - Under J1-B: in the copy, `amount` starts at `value` and `mean` at `average` (bar chart), `drawn` starts at `1` and `landed` at `true` (sparkline), both `useInView` calls and the stagger delays are deleted, and every remaining spring becomes a tween of at most `--duration-drawer` (220 ms) on `--ease-ui-out`.
  - In both: `Roll` and `Swap` are replaced by plain text. The readout is a line of its own with a reserved height, so a number that gains a digit moves nothing.
  - What still moves, only in answer to the reader: the cursor line and a bar's colour while scrubbing, `--duration-press` (120 ms) on `--ease-ui-out`, and not at all under `prefers-reduced-motion`.
  - The check that could go red: right after the data arrives, the chart's subtree has no running animation (`getAnimations({ subtree: true })` is empty) and each bar's path equals its path 500 ms later.
- **D5, data. No new API and no schema change.** Both charts read `GET /api/v1/usage/days` (`usageDaysDtoSchema`: `year`, `firstDate`, `today`, `days[{ date, reportsUploaded }]`), which the calendar already loads. Nothing is missing.
  - **Bars:** `buildUsageCalendar(days).months`, the twelve `{ month, reportsUploaded: number | null }` the month table shows, for the year the picker shows. Always twelve slots, January to December. A month with `null` (no day in it can have counts) draws no bar and reads "not counted"; upstream's `value: number` becomes `number | null`. The month that holds `today` reads "so far", as its card does.
  - **Trend:** the listed days of one month, from the same reply. The x axis is the month's own days (28 to 31), so both cards line up; the line runs only over days that can have counts (from `firstDate`, to `today`) and stops there, so an unfinished month does not fall to zero. A day not listed is zero. The scale starts at zero and its top is the busier of the two months' busiest days, shared by both cards (J4). One counted day draws the dot alone. A month with no counted day draws nothing and says "Not counted".
  - **Which request:** the month cards come from `GET /api/v1/usage`, which has no days. The page loads the current year's days once and gives that one reply to the cards and to the calendar; the calendar asks again only for another year. The reply lives in the page's own state and goes when the page unmounts. No module-level cache: it would outlive a sign-out. In January the previous month is in the year before: one more request to the same route with `year - 1`, and only when `firstDate` is not later than that year (the route answers 400 otherwise).
  - **Two reads, one meaning:** a card's "Reports uploaded" (`/usage`) and its trend (`/usage/days`) count the same thing (spec 028 D1 is spec 010 D3) at two moments. The trend's sentence names the busiest day and never repeats the month's total, so the two cannot disagree on screen.
  - **Failure:** if the days cannot be loaded, the cards keep their figures and the trend's place says "Daily trend not available". The calendar section keeps its own error and Retry.
- **D6, placement and words.** The bar chart sits in the "Reports uploaded per day" section, between the calendar's key and the month table, under the table's own caption ("Reports uploaded per month, 2026"), so chart and table read as one thing. Axis labels are the calendar's short month names; every label from the `sm` breakpoint up, every third (Jan, Apr, Jul, Oct) below it, in place of upstream's measuring. Its resting line is "Point at a month, or use the arrow keys, to see its count.", in the calendar readout's style; while a month is read it is "March 2026: 31 reports uploaded", "December 2026, so far: 4 reports uploaded" or "August 2026: not counted". The trend sits at the foot of each month card under a small "Per day" label, with one sentence below it: "Busiest day: Thursday, 3 December 2026, with 14 reports uploaded.", or "No reports uploaded.".
- **D7, layout stability.** Every state of a chart has the same box.
  - Bar chart: the readout line, the plot and the label row have fixed heights. `UsageCalendarSkeleton` gains one block of their sum, between the grid's block and the table's rows.
  - Trend: a fixed plot height of 48 px (`h-12`) at every width, in place of upstream's aspect ratio (disagreement 1), plus the label and one sentence line. `UsageSummary` renders that slot when `usage` is null, while the days load, when they fail and when they are not available, so `e2e/skeleton.spec.ts` "loading and loaded usage share card rows and storage position" keeps passing unchanged. That test is the guard: the storage section sits below the cards, so a slot that changes height moves it.
  - New check, same shape: the month chart's placeholder block while `/api/v1/usage/days` is held, and the loaded chart after it answers, differ by at most 1 px in height and width. (Amended while building: the spec first named the whole calendar section, but its placeholder has never matched the loaded calendar, 4 table rows against 12, so that check would fail before this change. Left as a follow-up.)
- **D8, accessibility and touch.**

  | | Upstream gives | The app adds or changes |
  | --- | --- | --- |
  | Bar chart, name | `figure` named by a hidden caption; the SVG is `role="img"` with a summary (average, highest, lowest) | The summary says total and busiest month, with no average (J3). Months not counted are left out of highest and lowest |
  | Bar chart, values | A visually hidden table of every value; a polite live line on range change | Both removed. The visible month table directly below is the record, and a second table would be read twice. A year change remounts the section, and its loading status already announces it |
  | Bar chart, slider | `role="slider"` over plot and axes (about 200 px tall, full width); arrows, Page keys, Home, End, Escape; `aria-valuetext` is the bar's label and value | Kept. A visible focus ring (`outline-ring`, as the calendar's cells). `aria-valuetext` from D6, "not counted" included. Focus starts on the latest counted month. With no counted month the slider is not rendered (disagreement 8) |
  | Trend (J2: picture) | Figure label with the latest value only; SVG hidden | `interactive` off: no tab stop, no pointer handlers. `role="img"` named "Reports uploaded per day, December 2026, so far", described by the visible sentence. The days themselves are in the calendar |
  | Trend as a scrubber (not chosen; kept for the record) | `role="slider"` on the plot; no table; `outline: none` | 48 px tall, so over the 44 px minimum; a focus ring; `aria-valuetext` in the calendar's words ("Thursday, 3 December 2026: 14 reports uploaded"); the sentence line becomes the readout |
  | Touch, both | `touch-action: pan-y` on the slider: a sideways drag scrubs, a vertical swipe scrolls the page. The value shows only while the finger is down | Kept. Nothing depends on scrubbing: every month is in the table and every day in the calendar |
  | Contrast | n/a | Bars and line at 3:1 or better against the card in both themes, measured (T009) |

- **D9, the month table folds away under the chart (founder, 2026-12-02, during the build: "replace the reports upload per month table with a graph so it looks less boring"; chose "Fold it away" over "Chart only").** The chart is the view. The month table stays whole, as the accessible record that D8 relies on, inside a native `<details>` directly under the chart, closed by default, with the summary "Monthly figures" at the 44 px control height (the app's disclosure pattern, `ResultDetails`). Not chosen: removing the table and restoring Arc's visually hidden one, which would leave sighted touch and keyboard users reading a month only by scrubbing. The calendar's placeholder shows the folded row instead of table rows.

## Out of scope

`animated-counter`, `metric-card`, `usage-meter`, `gauge` and Arc's heatmap; any change to `UsageCalendarYear`'s grid, key or table, or to `FunnelChart`; evaluations or storage as charts; any API, schema, migration or infrastructure change; a range switch on the bar chart (the year picker stays the only one); the marketing site.

## Notes for the build

- `fix/layout-shifts` (local, not on `origin` on 2026-12-02) changes `styles/tokens.css` and `styles/index.css` but no usage file. If it lands first, the build branch starts after it.
- Browser tests do not run in the sealed job (no browser in the image). They run in hosted CI or the founder's local browser job, and T011 says so in its result.
