// Adapted from Arc UI Sparkline; see README.md and LICENSE.md.
import { useElementWidth } from '@/hooks/useElementWidth';

export interface SparklineProps {
  /** One value per point, oldest first. `null` is a point with no value: the line does not cross it. */
  values: ReadonlyArray<number | null>;
  /** The top of the scale. The scale always starts at zero, so sparklines given the same top can be compared (specs/060 J4). */
  top: number;
  /** The drawing's name for assistive technology. */
  label: string;
  /** Id of the visible text that describes the drawing. */
  describedBy?: string;
}

type Point = [number, number];
/** The plot's height in pixels, `h-12` at every width (specs/060 D7), in place of upstream's aspect ratio. */
const HEIGHT = 48;
/** Room above the highest point for the end dot, and half the line width below the lowest, so zero lies on the baseline. */
const INSET = 5,
  CAP = 1.25;

/**
 * Upstream's smooth line through every point, sampled in unit space (x and y both 0 to 1, y up). Monotone cubic tangents keep it from swinging
 * past the data. Changed from upstream: it takes heights already scaled from zero, instead of stretching the data's own minimum to maximum.
 */
function curveFor(ys: number[]): Point[] {
  const last = ys.length - 1,
    step = 1 / last;
  const slopes = ys.slice(1).map((y, index) => (y - ys[index]!) / step);
  const tangents = ys.map(
    (_, index) =>
      (index === 0 || index === last
        ? slopes[0]!
        : (Math.sign(slopes[index - 1]!) + Math.sign(slopes[index]!)) *
          Math.min(Math.abs(slopes[index - 1]!), Math.abs(slopes[index]!), Math.abs(slopes[index - 1]! + slopes[index]!) / 4)) || 0,
  );
  if (last > 1) {
    tangents[0] = (3 * slopes[0]! - tangents[1]!) / 2;
    tangents[last] = (3 * slopes[last - 1]! - tangents[last - 1]!) / 2;
  }
  const samples = Math.max(1, Math.min(16, Math.round(128 / last)));
  const points: Point[] = [];
  for (let index = 0; index < last; index++)
    for (let sample = 0; sample < samples; sample++) {
      const t = sample / samples,
        t2 = t * t,
        t3 = t2 * t;
      const y = (2 * t3 - 3 * t2 + 1) * ys[index]! + (t3 - 2 * t2 + t) * step * tangents[index]! + (3 * t2 - 2 * t3) * ys[index + 1]! + (t3 - t2) * step * tangents[index + 1]!;
      points.push([(index + t) * step, Math.min(1, Math.max(0, y))]);
    }
  points.push([1, ys[last]!]);
  return points;
}

/** Runs of consecutive points that have a value, as [first, last] indexes. */
function runsOf(values: ReadonlyArray<number | null>): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  values.forEach((value, index) => {
    if (value === null) return;
    const run = runs.at(-1);
    if (run && run[1] === index - 1) run[1] = index;
    else runs.push([index, index]);
  });
  return runs;
}

/**
 * A small line over a run of values, drawn complete in its first frame (specs/060 D4): no draw-in, no landing dot, no rolling caption. It is a
 * picture, not a control (J2): no tab stop and no pointer handling. Give the reader the figures that matter as text beside it.
 */
export function Sparkline({ values, top, label, describedBy }: SparklineProps) {
  const [box, width] = useElementWidth<HTMLDivElement>();
  const scale = Math.max(top, 1);
  const x = (index: number) => (values.length < 2 ? width / 2 : (index / (values.length - 1)) * width);
  const y = (unit: number) => INSET + (1 - unit) * (HEIGHT - INSET - CAP);
  const unit = (index: number) => Math.min(1, Math.max(0, values[index]! / scale));
  const runs = width > 0 ? runsOf(values) : [];
  const end = runs.at(-1)?.[1];

  return (
    <div ref={box} className="h-12 w-full">
      <svg width="100%" height={HEIGHT} role="img" aria-label={label} aria-describedby={describedBy} className="block overflow-visible">
        <line className="stroke-divider" x1={0} x2="100%" y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} shapeRendering="crispEdges" />
        {runs.map(([first, last]) => {
          if (first === last) return null;
          const points = curveFor(Array.from({ length: last - first + 1 }, (_, offset) => unit(first + offset))).map(([px, py]): Point => [
            x(first) + px * (x(last) - x(first)),
            y(py),
          ]);
          const pairs = points.map(([px, py]) => `${px.toFixed(2)},${py.toFixed(2)}`);
          return (
            <g key={first} data-run={`${first}-${last}`}>
              <path className="fill-usage-1" d={`M${x(first).toFixed(2)},${HEIGHT}L${pairs.join('L')}L${x(last).toFixed(2)},${HEIGHT}Z`} />
              <polyline className="fill-none stroke-primary" points={pairs.join(' ')} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          );
        })}
        {/* Upstream's end dot: a zero-length round-capped stroke is a true circle in the line's colour, on the latest point. */}
        {end !== undefined && (
          <polyline
            data-part="end"
            className="fill-none stroke-primary"
            points={`${x(end).toFixed(2)},${y(unit(end)).toFixed(2)} ${x(end).toFixed(2)},${y(unit(end)).toFixed(2)}`}
            strokeWidth={7}
            strokeLinecap="round"
          />
        )}
      </svg>
    </div>
  );
}
