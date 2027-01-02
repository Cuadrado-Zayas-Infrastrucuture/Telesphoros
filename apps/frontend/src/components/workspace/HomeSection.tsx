import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * One section of Home. `quiet` is a section with nothing to act on (loading, empty or switched off): it takes one muted line, and its heading is
 * read by a screen reader only. The section is in place from the start either way (spec 049 M2).
 */
export function HomeSection({ name, icon: Icon, quiet = false, action, children }: { icon: LucideIcon; name: string; quiet?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <section
      aria-label={name}
      className={quiet ? 'flex w-full flex-col gap-1 px-1 text-sm' : 'flex w-full flex-col gap-1 rounded-xl border border-divider bg-panel px-3 py-2 text-sm sm:px-4'}
    >
      <div className={quiet ? 'sr-only' : 'flex min-h-control flex-wrap items-center justify-between gap-x-4 border-b border-divider'}>
        <h2 className="flex items-center gap-2 py-1 text-base sm:text-lg">
          <Icon aria-hidden="true" className="size-5 shrink-0 text-primary" />
          {name}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
