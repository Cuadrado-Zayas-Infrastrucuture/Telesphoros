import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { BarChart, type BarChartDatum } from './BarChart';

const DATA: BarChartDatum[] = [
  { key: 'a', label: 'Alpha', axisLabel: 'A', value: null },
  { key: 'b', label: 'Bravo', axisLabel: 'B', value: 2 },
  { key: 'c', label: 'Charlie', axisLabel: 'C', value: 4 },
  { key: 'd', label: 'Delta', axisLabel: 'D', value: 0 },
  { key: 'e', label: 'Echo', axisLabel: 'E', value: null },
];
const describeDatum = (datum: BarChartDatum) => `${datum.label}: ${datum.value === null ? 'not counted' : datum.value}`;
const chart = (data = DATA) =>
  render(<BarChart data={data} caption="Per item" label="Things" category="item" summary="Things: 6 in total." describe={describeDatum} hint="Point at an item." />);

describe('BarChart (adapted from Arc UI, specs/062-usage-charts)', () => {
  // jsdom computes no layout; the chart draws in the pixels it measures.
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(500);
  });
  afterEach(() => vi.restoreAllMocks());

  it('draws every bar at its full height in the first render, and none for a period with no value (D4)', () => {
    const { container } = chart();
    const bars = [...container.querySelectorAll('path[data-key]')];
    expect(bars.map((bar) => bar.getAttribute('data-key'))).toEqual(['b', 'c', 'd']);
    // The peak (4) on a scale topped at 4 reaches the top gridline: 12 px of room, then the 4 px corner radius.
    // Five 100 px slots; a bar fills 58% of its slot but never more than 28 px, centred.
    expect(bars[1]!.getAttribute('d')).toMatch(/^M236\.00 176V16\.00A4\.00 4\.00 0 0 1 /);
    // Zero is a flat line on the baseline.
    expect(bars[2]!.getAttribute('d')).toBe('M336.00 176H364.00Z');
    expect(screen.getByRole('img', { name: 'Things: 6 in total.' })).toBeInTheDocument();
  });

  it('starts on the latest period with a value, and reads periods with the arrow keys, Home, End and Escape', async () => {
    chart();
    const slider = screen.getByRole('slider', { name: 'Things, explore by item' });
    expect(slider).toHaveAttribute('aria-valuetext', 'Delta: 0');
    expect(screen.getByText('Point at an item.')).toBeInTheDocument();
    await userEvent.tab();
    expect(slider).toHaveFocus();
    expect(screen.getByText('Delta: 0', { selector: 'p' })).toBeInTheDocument();
    await userEvent.keyboard('{ArrowLeft}');
    expect(slider).toHaveAttribute('aria-valuetext', 'Charlie: 4');
    expect(slider).toHaveAttribute('aria-valuenow', '3');
    await userEvent.keyboard('{End}');
    expect(slider).toHaveAttribute('aria-valuetext', 'Echo: not counted');
    await userEvent.keyboard('{Home}');
    expect(slider).toHaveAttribute('aria-valuetext', 'Alpha: not counted');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByText('Point at an item.')).toBeInTheDocument();
  });

  it('steps the other bars back while one is read', async () => {
    const { container } = chart();
    await userEvent.tab();
    expect(container.querySelector('path[data-key="d"]')).toHaveAttribute('data-active', 'true');
    expect(container.querySelector('path[data-key="c"]')).toHaveClass('fill-usage-3');
    expect(container.querySelector('path[data-key="d"]')).toHaveClass('fill-primary');
  });

  it('labels its value axis in whole steps, even when every value is small or zero', () => {
    const ticks = (data: BarChartDatum[]) => [...chart(data).container.querySelectorAll('[aria-hidden="true"] > span.absolute.left-2\\.5')].map((tick) => tick.textContent);
    expect(ticks(DATA.map((datum) => ({ ...datum, value: datum.value === null ? null : 0 })))).toEqual(['0', '1']);
    expect(ticks(DATA.map((datum) => ({ ...datum, value: datum.value === null ? null : 2 })))).toEqual(['0', '1', '2']);
    expect(ticks(DATA)).toEqual(['0', '1', '2', '3', '4']);
  });

  it('offers no slider when no period has a value, and renders no hidden table beside the visible one', () => {
    chart(DATA.map((datum) => ({ ...datum, value: null })));
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = chart();
    expect(await axe(container)).toHaveNoViolations();
  });
});
