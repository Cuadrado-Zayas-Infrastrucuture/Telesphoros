import { Ban, CircleAlert, CircleCheck, CircleMinus } from 'lucide-react';
import { EhrOrderName, type EhrOrder } from './EhrOrderName';

export function EhrOrderResults({ rows, saved, done }: { rows: EhrOrder[]; saved: string[]; done: boolean }) {
  const title = done ? 'EHR medication orders' : 'Excluded from import';
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        {done ? <CircleCheck className="size-4 text-success" aria-hidden="true" /> : <Ban className="size-4 text-muted-foreground" aria-hidden="true" />}
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="ml-auto text-sm text-muted-foreground">
          {rows.length} {rows.length === 1 ? 'order' : 'orders'}
        </span>
      </div>
      <ul aria-label={title} className="divide-y divide-divider rounded-xl border border-divider px-3 sm:px-4">
        {rows.map((row) => {
          const added = saved.includes(row.requestId);
          const warning = row.reason && row.reason !== 'Already in chart' && row.reason !== 'Not an active order';
          const Icon = added ? CircleCheck : warning ? CircleAlert : CircleMinus;
          return (
            <li key={row.requestId} className="flex flex-col items-start gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <EhrOrderName row={row} />
              <span
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium ${added ? 'bg-success-surface text-success' : warning ? 'bg-warning-surface text-warning' : 'bg-surface text-muted-foreground'}`}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {added ? 'Added' : (row.reason ?? 'Skipped')}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
