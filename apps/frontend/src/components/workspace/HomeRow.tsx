import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One line of work on Home: who, what to do, and one detail under it. The whole line is one link to the page where the work is done.
 * `isIdentifier` is for a patient whose code could not be read: the identifier shows instead (WL-9).
 */
export function HomeRow({
  to,
  who,
  isIdentifier = false,
  what,
  detail,
  warn = false,
  label,
}: {
  to: string;
  who: string;
  isIdentifier?: boolean;
  what: ReactNode;
  detail?: ReactNode;
  warn?: boolean;
  /** The link's name, only when the visible words are not enough (a drug name in Tall Man letters). */
  label?: string;
}) {
  return (
    <li>
      <Link
        to={to}
        aria-label={label}
        className="group -mx-2 flex min-h-control items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted focus-visible:bg-muted motion-reduce:transition-none"
      >
        <span className="grid min-w-0 flex-1 gap-x-4 gap-y-1 sm:grid-cols-5">
          <span className={cn('font-semibold wrap-anywhere sm:col-span-2', isIdentifier ? 'font-mono text-xs' : 'slashed-zero')}>{who}</span>{' '}
          <span className="flex min-w-0 flex-col gap-0.5 sm:col-span-3">
            <span className="font-medium wrap-anywhere underline-offset-2 group-hover:underline">{what}</span>{' '}
            {detail && (
              <span data-row-detail className={warn ? 'font-medium text-warning' : 'text-muted-foreground'}>
                {detail}
              </span>
            )}
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}
