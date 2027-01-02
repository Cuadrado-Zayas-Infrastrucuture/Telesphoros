import type { reconciliation } from '@/lib/ehrIntake';

export type EhrOrder = Awaited<ReturnType<typeof reconciliation>>['rows'][number];

export function EhrOrderName({ row }: { row: EhrOrder }) {
  return (
    <span className="min-w-0 flex-1">
      <strong className="block font-semibold">{row.verified ?? row.name}</strong>
      <span className="block text-sm text-muted-foreground">
        {row.verified && row.verified.toLowerCase() !== row.name.toLowerCase() && `EHR: ${row.name} / `}
        {row.status === 'active' ? 'Active order' : row.status}
        {row.code && ` / RxNorm ${row.code}`}
      </span>
    </span>
  );
}
