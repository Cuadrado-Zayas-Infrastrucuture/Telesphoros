import { BookX, Check, CircleSlash, FileQuestion, Pause, type LucideIcon } from 'lucide-react';
import type { Outcome } from '@telesphoros/cpic-schema/vocabulary';
import { cn } from '@/lib/utils';
import { knownOutcome, outcomeLabel } from '@/lib/resultStatus';

/**
 * C2/C3/M3: the one badge for an outcome, used everywhere an outcome is shown (stored-result rows, result details, genomic check
 * rows, held-result lines). Icon, word and tone together, never colour alone (docs/design/outcomes-and-reason-codes.md): a
 * recommendation is the primary teal, never success green, and a held result is the warning tone. No-guidance outcomes get the same
 * size and the same border treatment in a neutral tone, so "no guidance" never reads as "nothing to see". An outcome this screen does
 * not know reads as "Could not be evaluated", never as a recommendation.
 */
const BADGE: Readonly<Record<Outcome, { icon: LucideIcon; className: string }>> = {
  shown: { icon: Check, className: 'border-primary bg-muted text-primary' },
  held: { icon: Pause, className: 'border-warning bg-warning-surface text-warning' },
  abstained: { icon: CircleSlash, className: 'border-border bg-muted text-foreground' },
  'no-published-recommendation': { icon: BookX, className: 'border-border bg-muted text-foreground' },
  'no-guideline': { icon: FileQuestion, className: 'border-border bg-muted text-foreground' },
};

export function OutcomeBadge({ outcome, inline = false }: { outcome: string; inline?: boolean }) {
  const known = knownOutcome(outcome);
  const { icon: Icon, className } = BADGE[known];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm font-semibold', className, inline ? 'bg-transparent' : 'rounded-full border px-2 py-0.5')}>
      <Icon className="size-4" aria-hidden="true" />
      {outcomeLabel(known)}
    </span>
  );
}
