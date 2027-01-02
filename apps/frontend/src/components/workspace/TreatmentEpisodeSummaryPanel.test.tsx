import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TreatmentEpisodeSummary } from '@telesphoros/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

const NOW = '2027-01-02T12:00:00.000Z';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const SUMMARY: TreatmentEpisodeSummary = {
  definition: 'treatment-episode-outcomes-v1',
  asOf: NOW,
  distinctPatients: 2,
  distinctEpisodes: 3,
  pgxGuidedEpisodes: 2,
  episodesWithBaseline: 2,
  episodesWithBaselineAndFollowup: 1,
  adverseEventEpisodes: 1,
  severeAdverseEventEpisodes: 1,
  byStatus: { active: 1, paused: 0, completed: 1, discontinued: 1 },
  byLatestOutcome: {
    improved: 1,
    unchanged: 0,
    worsened: 0,
    adverseEventStop: 1,
    lackOfEfficacyStop: 0,
    completed: 0,
    notAssessed: 0,
    noObservation: 1,
  },
};

function openFollowups(summaryResponse: () => Response) {
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input), 'http://synthetic').pathname;
    if (path === '/api/v1/treatment-episodes/summary') return summaryResponse();
    if (path === '/api/v1/followups/closures') return json({ items: [] });
    if (path === '/api/v1/followups') return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (path.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    return json({ roles: ['clinician'] });
  });
  return { view: renderApp('/follow-ups', { signedInAs: ['clinician'], fetchImpl }), fetchImpl };
}

describe('TreatmentEpisodeSummaryPanel on Follow-ups page', () => {
  it('stays collapsed by default, then loads explicit patient and episode denominators with no axe violations', async () => {
    const { view, fetchImpl } = openFollowups(() => json(SUMMARY));
    const toggle = await screen.findByRole('button', { name: /Treatment episode outcomes/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(fetchImpl.mock.calls.some(([input]) => String(input).includes('/treatment-episodes/summary'))).toBe(false);

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = within(await screen.findByRole('region', { name: 'Treatment episode outcomes' }));
    expect(await panel.findByText('3 episodes across 2 patients · 2 PGx-guided')).toBeVisible();
    expect(panel.getByText(/Baseline recorded: 2 · Paired baseline and follow-up: 1 · Adverse events: 1 \(1 severe grade 3–5\)/)).toBeVisible();
    expect(panel.getByText(/Status: 1 active · 0 paused · 1 completed · 1 discontinued/)).toBeVisible();
    expect(panel.getByRole('row', { name: /Improved/ })).toHaveTextContent('1');
    expect(panel.getByRole('row', { name: /Stopped — adverse event/ })).toHaveTextContent('1');
    expect(panel.getByRole('row', { name: /No observation recorded/ })).toHaveTextContent('1');
    expect(await axe(view.container)).toHaveNoViolations();
  });

  it('shows a safe alert and retry control when the summary read fails', async () => {
    openFollowups(() => json({}, 503));
    await userEvent.click(await screen.findByRole('button', { name: /Treatment episode outcomes/ }));
    const panel = within(await screen.findByRole('region', { name: 'Treatment episode outcomes' }));
    expect(await panel.findByRole('alert')).toHaveTextContent('Treatment episode summary is unavailable.');
    expect(panel.getByRole('button', { name: 'Retry treatment episode summary' })).toBeVisible();
  });
});
