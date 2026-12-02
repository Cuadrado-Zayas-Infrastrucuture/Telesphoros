# Arc UI adaptations

Source: https://github.com/kuratlielia/arc-library/blob/8302b52ed9dc79ae7ca699b158a98dfdf09656f7/registry/components/tooltip/tooltip.tsx and `tooltip.module.css` beside it
MIT © 2026 Elia Kuratli. License retained beside this component. Read from the repository on 2026-11-18; the registry entry (`https://uiarc.dev/r/tooltip.json`) and the `shadcn` installer were not used.

`Tooltip` (specs/042) keeps upstream's shape: its own provider, a trigger that keeps the child's element, a portalled label, a 250 ms delay before the first showing, an 8 px gap, a 15rem width, and a fade that starts from `@starting-style`. Like upstream it is built on `@radix-ui/react-tooltip`. Changes from upstream:

- No `motion`: the text morph for a label that changes while open is gone. A label here is a fixed name.
- No shared skip window between tooltips, so each one waits its own delay.
- No CSS module and none of Arc's token file (`foundation.css`). The styles are `src/styles/tooltip.css` on this app's tokens: the page's text and background colours swapped, `--radius-2`, `--elevation-panel`.
- It leaves at once instead of fading out.
- The prop is `label: string`, not `content: ReactNode`: a tooltip here only repeats a control's name (specs/042 D3).

## `BarChart` and `Sparkline` (specs/060, 2026-12-02)

Source, at the same commit:

- https://github.com/kuratlielia/arc-library/blob/8302b52ed9dc79ae7ca699b158a98dfdf09656f7/registry/components/bar-chart/bar-chart.tsx and `bar-chart.module.css` beside it
- https://github.com/kuratlielia/arc-library/blob/8302b52ed9dc79ae7ca699b158a98dfdf09656f7/registry/components/sparkline/sparkline.tsx and `sparkline.module.css` beside it

MIT © 2026 Elia Kuratli, the licence beside these files. Read from the repository on 2026-12-02 (SHA-256 of each file in specs/060); the registry entries and the `shadcn` installer were not used.

Kept from upstream: the bar chart's `scaleFor` gridlines, `barPath` and its slot constants (12 px of room above the top gridline, bars filling 58% of a slot and never wider than 28 px, a 4 px radius on the data end), its slider's key map (arrows, Page keys, Home, End, Escape) and pointer reading with `touch-action: pan-y`; the sparkline's monotone cubic `curveFor` and its round-capped end dot. Changes from upstream, in both:

- No `motion` (specs/060 J1). Nothing moves on load: no growing bars, no drawn line, no landing dot, no rolling or blurred number (D4). Geometry is computed in render from the data and the measured width (`hooks/useElementWidth`), so the first painted frame is the final one. The only transition is a bar's fill when a reader picks it, at `--duration-press` on `--ease-ui-out`, and none under reduced motion (`.chart-mark`, index.css).
- No CSS modules and none of Arc's tokens: Tailwind classes on this app's tokens. Bars and line `--primary`, the other bars `--usage-step-3` while one is read (`--usage-step-2` measured 2.7:1 against the card, under 3:1), the fill under the line `--usage-step-1`, gridlines `--divider`, the baseline `--border`, labels `--muted-foreground`. Both themes come from the tokens.
- A value can be `null` (a period with no value): no bar, and the line does not cross it.

`BarChart` only:

- No headline, average line or average label (J3); one readout line below the plot instead, with a fixed height.
- No cursor line: the read bar keeps `--primary` while the others step back.
- No visually hidden table and no live region: the consumer shows the figures as a visible table (the Usage month table does).
- Axis labels are placed by percentage, every one from `sm` up and every `compactEvery` below it, instead of measuring and thinning.
- The slider gets a visible focus ring (upstream relies on `foundation.css`), starts on the latest period with a value, and is not rendered when no period has one.
- Gridline steps are whole numbers (the values are counts). Upstream's fractional steps for small data read "1, 1, 1, 0, 0" once rounded; seen in the browser run of 2026-12-02 on an organization with no uploads.
- Fixed 12 slots are drawn left to right; no range switch, so no zoom, morph or rescale springs.

`Sparkline` only:

- Not interactive (J2): no slider, no tab stop, no caption row, no `value`, `change` or `tone` (status is a word here).
- The scale starts at zero and its top is given (`top`), so two sparklines can share one (J4). Upstream stretches each series from its own minimum to maximum, and lays all-equal data at half height.
- A fixed 48 px height at every width; upstream's `width` and `height` were an aspect ratio.
- `role="img"` with a name and `aria-describedby` for the visible sentence beside it; upstream named the figure by its latest value only.

## Arc UI parts deliberately not adopted (2026-11-18)

Checked for specs/042 against Arc UI's free set. Each one below was left out for a reason, not overlooked:

| Item | Why not |
| --- | --- |
| `popover` | Its only use here would be the "About…" info buttons, whose text opens on the page by a decision (specs/041 D7). |
| `hover-card` | Content that needs hover is out of reach on touch. Native disclosure is the pattern here. |
| `cookie-consent` | `components/privacy/StorageConsentProvider` already does this, with tests. |
| `chat-thread` | `components/prompt-kit` already does this. |
| `usage-meter` | It shows use against a plan limit, and no plan limit was found in the product. Its status badge is against the branding rules (status is a word). |
| `activity-heatmap` | `components/usage/UsageCalendar` already does this. |
| `rating`, `time-picker` | No place for either was found. |
| other charts, `date-range-picker`, `resizable-panels` | Possible later, each with its own spec. `bar-chart` and `sparkline` were adopted on 2026-12-02 (above). |
| `animated-counter`, `metric-card`, `gauge` (specs/060, 2026-12-02) | The first two roll up from zero on load and move their neighbours when the digit count changes; `gauge`, like `usage-meter`, needs a limit the product does not have. |
