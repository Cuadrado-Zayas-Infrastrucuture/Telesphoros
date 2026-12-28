import type { ReactNode } from 'react';

/**
 * One section of Home. `quiet` is a section with nothing to act on (loading, empty or switched off): it takes one muted line, and its heading is
 * read by a screen reader only. The section is in place from the start either way (spec 049 M2).
 */
export function HomeSection({ name, quiet = false, action, children }: { name: string; quiet?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={name} className="flex w-full flex-col gap-1 text-sm">
      <div className={quiet ? 'sr-only' : 'flex flex-wrap items-center justify-between gap-x-4'}>
        <h2 className="text-lg">{name}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
