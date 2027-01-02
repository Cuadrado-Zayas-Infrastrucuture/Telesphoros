// Composed after the shadcn/ui Skeleton "Table" example (https://ui.shadcn.com/docs/components/base/skeleton, MIT).
import { cn } from '@/lib/utils';
import { Skeleton } from './Skeleton';

/**
 * Placeholder rows for a table body. `columns` gives each cell's bar widths: one width is a single line, two widths stack a second, shorter
 * line (a name over its detail). Decorative; the table's own status text announces loading.
 */
export function SkeletonTableRows({ columns, rows = 5 }: { columns: ReadonlyArray<readonly [string, string?]>; rows?: number }) {
  return (
    <tbody aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <tr key={index} className="border-b border-divider">
          {columns.map(([first, second], cell) => (
            <td key={cell} className={cell === 0 ? 'border-l-2 border-transparent px-3 py-0' : 'px-1 py-2 sm:px-3'}>
              <div className={cell === 0 ? 'flex h-12 items-center' : undefined}>
                <Skeleton className={cn('h-4', first)} />
              </div>
              {second && (
                <div className="flex h-6 items-center pb-2">
                  <Skeleton className={cn('h-3', second)} />
                </div>
              )}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}
