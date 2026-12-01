import type { Database } from '../db/database';

/** The help lane's caps (help-lane.md FR-H10): model calls per organization per UTC day, and for the whole fleet per UTC month. 0 admits none. */
export interface HelpCapLimits {
  tenantDaily: number;
  fleetMonthly: number;
}

/**
 * Spec 053 C3b (decision C3-D1): Help's own caps, so Help can never spend the clinical lane's budget. `admit` is asked once per question, only when the model is
 * about to be called, and adds one to both counters when both are below their caps. A counter only ever grows.
 */
export abstract class HelpCaps {
  abstract admit(tenantId: string, actor: string): Promise<boolean>;
}

/** STORAGE_DRIVER=memory: one process's counters, for development and the memory test tier. The database's are the real ones (help_model_admit, 0078). */
export class InMemoryHelpCaps extends HelpCaps {
  private readonly used = new Map<string, number>();

  constructor(
    private readonly limits: HelpCapLimits,
    private readonly now: () => Date = () => new Date(),
  ) {
    super();
  }

  admit(tenantId: string): Promise<boolean> {
    const at = this.now().toISOString();
    const fleet = `fleet ${at.slice(0, 7)}`;
    const tenant = `tenant ${at.slice(0, 10)} ${tenantId}`;
    const fleetUsed = this.used.get(fleet) ?? 0;
    const tenantUsed = this.used.get(tenant) ?? 0;
    if (fleetUsed >= this.limits.fleetMonthly || tenantUsed >= this.limits.tenantDaily) return Promise.resolve(false);
    this.used.set(fleet, fleetUsed + 1);
    this.used.set(tenant, tenantUsed + 1);
    return Promise.resolve(true);
  }
}

/** STORAGE_DRIVER=postgres: `help_model_admit` (migration 0078), which takes the organization from the transaction's binding, never from an argument. */
export class PostgresHelpCaps extends HelpCaps {
  constructor(
    private readonly db: Database,
    private readonly limits: HelpCapLimits,
  ) {
    super();
  }

  admit(tenantId: string, actor: string): Promise<boolean> {
    if (this.limits.tenantDaily === 0 || this.limits.fleetMonthly === 0) return Promise.resolve(false);
    return this.db.withTenant(
      tenantId,
      async (c) => {
        const { rows } = await c.query<{ admitted: boolean }>('SELECT public.help_model_admit($1, $2) AS admitted', [this.limits.tenantDaily, this.limits.fleetMonthly]);
        return rows[0]?.admitted === true;
      },
      { actor },
    );
  }
}
