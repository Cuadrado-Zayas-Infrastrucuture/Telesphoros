import { InMemoryHelpCaps } from './help-caps';

// Spec 053 C3b (help-lane.md FR-H10): the memory tier's caps behave as the database's do (test/db/help-model-usage.pg-spec.ts). Synthetic organization ids only.
describe('InMemoryHelpCaps', () => {
  let now = new Date('2026-12-01T10:00:00Z');
  const clock = () => now;

  it('admits up to the organization cap per UTC day, then refuses, and a new day starts again', async () => {
    const caps = new InMemoryHelpCaps({ tenantDaily: 2, fleetMonthly: 100 }, clock);
    expect([await caps.admit('org-a'), await caps.admit('org-a'), await caps.admit('org-a')]).toEqual([true, true, false]);
    expect(await caps.admit('org-b')).toBe(true); // another organization has its own day
    now = new Date('2026-12-02T00:00:00Z');
    expect(await caps.admit('org-a')).toBe(true);
  });

  it('shares the fleet cap across organizations for the UTC month', async () => {
    now = new Date('2026-12-15T10:00:00Z');
    const caps = new InMemoryHelpCaps({ tenantDaily: 10, fleetMonthly: 2 }, clock);
    expect([await caps.admit('org-a'), await caps.admit('org-b'), await caps.admit('org-c')]).toEqual([true, true, false]);
    now = new Date('2027-01-01T00:00:00Z');
    expect(await caps.admit('org-c')).toBe(true);
  });

  it('admits nothing with a cap of 0, the default until spec 053 C4 sets the caps', async () => {
    expect(await new InMemoryHelpCaps({ tenantDaily: 0, fleetMonthly: 100 }, clock).admit('org-a')).toBe(false);
    expect(await new InMemoryHelpCaps({ tenantDaily: 100, fleetMonthly: 0 }, clock).admit('org-a')).toBe(false);
  });
});
