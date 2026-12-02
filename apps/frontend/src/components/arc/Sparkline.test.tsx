import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { Sparkline } from './Sparkline';

const ys = (points: string | null) => (points ?? '').split(/[ L]/).map((pair) => pair.split(',')[1]);
const line = (container: HTMLElement) => container.querySelector('g[data-run] polyline');
const end = (container: HTMLElement) => container.querySelector('polyline[data-part="end"]');

describe('Sparkline (adapted from Arc UI, specs/062-usage-charts)', () => {
  // jsdom computes no layout; the line draws in the pixels it measures.
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300);
  });
  afterEach(() => vi.restoreAllMocks());

  it('lays all-zero data on the baseline, not at half height as upstream does', () => {
    const { container } = render(<Sparkline values={[0, 0, 0, 0]} top={1} label="Flat" />);
    expect(new Set(ys(line(container)!.getAttribute('points')))).toEqual(new Set(['46.75']));
  });

  it('scales from zero to the given top, so a value at half the top sits halfway up', () => {
    const { container } = render(<Sparkline values={[0, 5]} top={10} label="Half" />);
    // 5 px of room above, 1.25 px below: halfway is 5 + 0.5 × 41.75.
    expect(end(container)).toHaveAttribute('points', '300.00,25.88 300.00,25.88');
  });

  it('stops the line at the last point with a value, and draws one value as the dot alone', () => {
    const { container, rerender } = render(<Sparkline values={[1, 2, null, null]} top={2} label="Stops" />);
    expect(container.querySelector('g[data-run]')).toHaveAttribute('data-run', '0-1');
    expect(end(container)!.getAttribute('points')).toMatch(/^100\.00,/);
    rerender(<Sparkline values={[null, 3, null]} top={3} label="One" />);
    expect(container.querySelector('g[data-run]')).not.toBeInTheDocument();
    expect(end(container)).toHaveAttribute('points', '150.00,5.00 150.00,5.00');
  });

  it('draws complete in its first render and is a picture, not a control (D4, J2)', () => {
    const { container } = render(<Sparkline values={[1, 3, 2]} top={3} label="Reports uploaded per day, May 2026" describedBy="sentence" />);
    expect(line(container)).toBeInTheDocument();
    expect(end(container)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Reports uploaded per day, May 2026' })).toHaveAttribute('aria-describedby', 'sentence');
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(container.querySelector('[tabindex]')).not.toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = render(<Sparkline values={[1, 3, 2]} top={3} label="Trend" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
