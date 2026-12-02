// Adapted from Arc UI BarChart; see README.md and LICENSE.md.
import { type KeyboardEvent, type PointerEvent, useId, useState } from 'react';
import { useElementWidth } from '@/hooks/useElementWidth';
import { cn } from '@/lib/utils';

export interface BarChartDatum {
  /** Stable identity, such as `2026-03`. */
  key: string;
  /** Full label, for the readout and assistive technology. */
  label: string;
  /** Short label under the bar. */
  axisLabel: string;
  /** `null` is a period with no value: no bar is drawn, and `describe` says why. */
  value: number | null;
}

export interface BarChartProps {
  data: readonly BarChartDatum[];
  /** Visible caption above the chart. */
  caption: string;
  /** What is measured, for the slider's name. */
  label: string;
  /** What one bar stands for, lower case, for the slider's name ("month"). */
  category: string;
  /** The drawing's name for assistive technology: one sentence with the figures that matter. */
  summary: string;
  /** What one bar says, in the readout and as the slider's value text. */
  describe: (datum: BarChartDatum) => string;
  /** The readout while no bar is read. */
  hint: string;
  /** Below the `sm` breakpoint, an axis label shows on every this many bars, counted from the first. */
  compactEvery?: number;
  formatValue?: (value: number) => string;
}

/** Upstream's room above the top gridline, the share of each slot a bar fills, its widest size, and the radius of its data end. */
const TOP = 12,
  FILL = 0.58,
  MAX_BAR = 28,
  RADIUS = 4;
/** The plot's height in pixels: upstream's default, and `h-44`, so the plot holds its size before it is measured. */
const HEIGHT = 176;
const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Upstream: clean gridlines, the smallest step of 1, 2, 3 or 5 that covers the data in four rows or fewer. Changed: steps are whole numbers,
 * because the values are counts. Upstream's steps of 0.3 for small data read "1, 1, 1, 0, 0" once rounded.
 */
function scaleFor(max: number) {
  const safe = Math.max(max, 1);
  const magnitude = Math.max(1, 10 ** Math.floor(Math.log10(safe / 4)));
  for (const factor of [1, 2, 3, 5, 10]) {
    const step = factor * magnitude,
      rows = Math.ceil(safe / step);
    if (rows <= 4) return { top: rows * step, ticks: Array.from({ length: rows + 1 }, (_, row) => row * step) };
  }
  return { top: safe, ticks: [0, safe] };
}

/** Upstream: a column that rises from a square baseline to a softly rounded data end. */
function barPath(x: number, w: number, h: number, base: number) {
  if (w <= 0 || h <= 0.01) return `M${x.toFixed(2)} ${base}H${(x + Math.max(w, 0)).toFixed(2)}Z`;
  const r = Math.min(RADIUS, w / 2, h),
    top = base - h,
    f = (value: number) => value.toFixed(2);
  return `M${f(x)} ${base}V${f(top + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(top)}H${f(x + w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(top + r)}V${base}Z`;
}

/**
 * One measure across a run of periods, as columns (specs/060-usage-charts). Drawn in its final state in the first frame: no entrance, no
 * average, no rolling number (D4, J3). Hover, drag or the arrow keys read one bar into the readout below; nothing else depends on it.
 */
export function BarChart({ data, caption, label, category, summary, describe, hint, compactEvery = 3, formatValue = (value) => grouped.format(value) }: BarChartProps) {
  const [plot, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const captionId = useId();
  const last = data.length - 1;
  const latest = data.findLastIndex((datum) => datum.value !== null);
  const index = active === null ? null : clamp(active, 0, last);
  const { top, ticks } = scaleFor(Math.max(0, ...data.map((datum) => datum.value ?? 0)));
  const slot = width / Math.max(1, data.length);
  const size = Math.min(slot * FILL, MAX_BAR);
  const rowY = (value: number) => Math.round(HEIGHT - (value / top) * (HEIGHT - TOP)) + 0.5;

  const pointAt = (clientX: number) => {
    const rect = plot.current?.getBoundingClientRect();
    if (!rect?.width) return latest;
    return clamp(Math.floor(((clientX - rect.left) / rect.width) * data.length), 0, last);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && index !== null) {
      event.preventDefault();
      setActive(null);
      return;
    }
    const from = index ?? latest,
      page = Math.min(7, data.length);
    const moves: Record<string, number> = {
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      PageDown: from - page,
      PageUp: from + page,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(clamp(next, 0, last));
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse') event.currentTarget.setPointerCapture?.(event.pointerId);
    setActive(pointAt(event.clientX));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' || event.buttons) setActive(pointAt(event.clientX));
  };
  const reading = index === null ? null : data[index];

  return (
    <figure aria-labelledby={captionId} className="m-0 flex min-w-0 flex-col gap-2 tabular-nums">
      <figcaption id={captionId} className="text-sm text-muted-foreground">
        {caption}
      </figcaption>
      <div className="relative flex min-w-0 flex-col">
        <div className="flex min-w-0">
          <div ref={plot} className="h-44 min-w-0 flex-1">
            <svg width="100%" height={HEIGHT} role="img" aria-label={summary} className="block overflow-hidden">
              {ticks
                .filter((value) => value > 0)
                .map((value) => (
                  <line key={value} className="stroke-divider" x1={0} x2="100%" y1={rowY(value)} y2={rowY(value)} shapeRendering="crispEdges" />
                ))}
              {data.map((datum, at) =>
                datum.value === null ? null : (
                  <path
                    key={datum.key}
                    data-key={datum.key}
                    data-active={at === index || undefined}
                    className={cn('chart-mark', index !== null && at !== index ? 'fill-usage-3' : 'fill-primary')}
                    d={barPath((at + 0.5) * slot - size / 2, size, (datum.value / top) * (HEIGHT - TOP), HEIGHT)}
                  />
                ),
              )}
              <line className="stroke-border" x1={0} x2="100%" y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} shapeRendering="crispEdges" />
            </svg>
          </div>
          <div aria-hidden="true" className="relative w-13 shrink-0">
            {ticks.map((value) => (
              <span key={value} className="absolute left-2.5 -translate-y-1/2 text-xs leading-none text-muted-foreground" style={{ top: rowY(value) }}>
                {formatValue(value)}
              </span>
            ))}
          </div>
        </div>
        <div aria-hidden="true" data-part="axis" className="relative mr-13 h-6">
          {data.map((datum, at) => (
            <span
              key={datum.key}
              className={cn('absolute top-2 -translate-x-1/2 text-xs leading-none whitespace-nowrap text-muted-foreground', at % compactEvery !== 0 && 'hidden sm:block')}
              style={{ left: `${((at + 0.5) / Math.max(1, data.length)) * 100}%` }}
            >
              {datum.axisLabel}
            </span>
          ))}
        </div>
        {/* Upstream's scrubber over the plot and its axes. A sideways drag reads bars; a vertical swipe still scrolls the page. Nothing to read, no stop. */}
        {latest >= 0 && (
          <div
            role="slider"
            tabIndex={0}
            aria-label={`${label}, explore by ${category}`}
            aria-orientation="horizontal"
            aria-valuemin={1}
            aria-valuemax={data.length}
            aria-valuenow={(index ?? latest) + 1}
            aria-valuetext={describe(data[index ?? latest]!)}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => {
              if (event.pointerType !== 'mouse') setActive(null);
            }}
            onPointerCancel={() => setActive(null)}
            onPointerLeave={(event) => {
              if (event.pointerType === 'mouse') setActive(null);
            }}
            onKeyDown={onKeyDown}
            onFocus={() => setActive((current) => current ?? latest)}
            onBlur={() => setActive(null)}
            className="absolute inset-0 touch-pan-y rounded-sm select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
        )}
      </div>
      <p className="min-h-10 text-sm text-muted-foreground">{reading ? describe(reading) : hint}</p>
    </figure>
  );
}
