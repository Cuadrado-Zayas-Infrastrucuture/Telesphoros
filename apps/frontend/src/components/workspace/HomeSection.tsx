import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * One section of Home. `quiet` is a section with nothing to act on (loading, empty or switched off): it takes one muted line, and its heading is
 * read by a screen reader only. The section is in place from the start either way (spec 049 M2).
 */
export function HomeSection({
  name,
  title = name,
  icon: Icon,
  quiet = false,
  action,
  children,
}: {
  icon: LucideIcon;
  name: string;
  title?: string;
  quiet?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={name} className={quiet ? 'py-2 text-sm text-muted-foreground' : 'grid items-start gap-x-4 py-2 text-sm xl:grid-cols-4'}>
      <div className={quiet ? 'sr-only' : 'flex min-h-control flex-wrap items-center justify-between gap-x-2 xl:flex-col xl:items-start'}>
        <h2 className="flex items-center min-h-control gap-2 text-base">
          <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
          {title}
        </h2>
        {action}
      </div>
      <div className={quiet ? 'flex min-h-15 flex-col justify-center sm:min-h-control' : 'min-w-0 max-sm:min-h-16 xl:col-span-3'}>{children}</div>
    </section>
  );
}
