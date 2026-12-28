import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';

/** A read that failed says so in its own section, with a Retry for that read only (WL-2). */
export function HomeFailure({ children, retry, onRetry }: { children: ReactNode; retry: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <p>{children}</p>
      <Button variant="outline" size="sm" className="min-h-control" onClick={onRetry}>
        {retry}
      </Button>
    </div>
  );
}
