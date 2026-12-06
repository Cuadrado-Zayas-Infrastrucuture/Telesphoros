import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';

/**
 * One row of a list of questions to ask or articles to open (plan-slice-c1c.md sections 7 and 8): its words in the regular weight, so a list
 * of rows reads as a list and not as a block of bold text, then an arrow at its end so it reads as something that opens. Screen readers skip
 * the arrow, so a row is named by its words alone.
 */
export function HelpListRow({ children, onSelect }: { children: ReactNode; onSelect: () => void }) {
  return (
    <Button variant="ghost" className="min-h-control w-full justify-between gap-3 text-left font-normal whitespace-normal" onClick={onSelect}>
      <span>{children}</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </Button>
  );
}
