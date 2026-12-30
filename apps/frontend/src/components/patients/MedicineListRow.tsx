import { ChevronRight } from 'lucide-react';
import { LIST_WORDS } from '@/lib/genomicProfileWords';

/** One medicine on the list: its name, then in words whatever matters before it is opened (CW-4). */
export function MedicineListRow({ name, lines, open, onOpen, pending }: { pending: boolean; name: string; lines: readonly string[]; open: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-current={open ? 'true' : undefined}
      onClick={onOpen}
      className={`relative flex min-h-control w-full flex-col items-start justify-center gap-0.5 border-l-4 py-2 pr-7 pl-3 text-left hover:bg-muted ${open ? 'border-l-primary bg-primary/10' : 'border-l-transparent'}`}
    >
      <ChevronRight aria-hidden="true" className="absolute top-3 right-2 size-4 text-muted-foreground" />
      <span className="flex w-full items-baseline justify-between gap-2">
        <span className={open ? 'font-semibold wrap-anywhere text-primary' : 'font-medium wrap-anywhere'}>{name}</span>
        {pending && <span className="text-sm font-medium text-primary">{LIST_WORDS.review}</span>}
      </span>{' '}
      {lines.map((line) => (
        <span key={line} className="text-sm text-muted-foreground">
          {line}.{' '}
        </span>
      ))}
    </button>
  );
}
