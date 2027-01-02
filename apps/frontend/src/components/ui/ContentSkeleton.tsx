import { Skeleton } from './Skeleton';

/** Shared read-loading layouts. Placeholders contain no invented patient or result data. */
export function ContentSkeleton({ label, variant = 'list' }: { label: string; variant?: 'list' | 'detail' | 'compact' | 'page' | 'message' | 'line' | 'notice' | 'action' }) {
  // A short status sentence wraps onto a second line on narrow screens.
  if (variant === 'message' || variant === 'line' || variant === 'notice' || variant === 'action')
    return (
      <div role="status">
        <span className="sr-only">{label}</span>
        <div className="flex h-lh items-center">
          <Skeleton className="h-4 w-full max-w-96" />
        </div>
        {variant !== 'line' && (
          <div className="flex h-lh items-center sm:hidden">
            <Skeleton className={variant === 'notice' ? 'h-4 w-full' : 'h-4 w-1/3'} />
          </div>
        )}
        {variant === 'notice' && (
          <div className="flex h-lh items-center sm:hidden">
            <Skeleton className="h-4 w-1/3" />
          </div>
        )}
        {variant === 'action' && <Skeleton className="mt-4 h-12 w-full" />}
      </div>
    );
  return (
    <div className="flex w-full min-w-0 flex-col gap-3" aria-busy="true">
      {label && (
        <p role="status" className="sr-only">
          {label}
        </p>
      )}
      <div aria-hidden="true" className="flex min-w-0 flex-col gap-3">
        {(variant === 'page' || variant === 'detail') && <Skeleton className="h-8 w-48 max-w-full" />}
        {Array.from({ length: variant === 'compact' ? 2 : 3 }, (_, index) => (
          <div key={index} className={variant === 'compact' ? 'flex flex-col gap-2 py-1' : 'flex flex-col gap-3 rounded-lg border border-divider p-4'}>
            <Skeleton className="h-4 w-2/3" />
            {variant !== 'compact' && <Skeleton className="h-4 w-1/2" />}
            {(variant === 'page' || variant === 'detail') && <Skeleton className="h-10 w-full" />}
          </div>
        ))}
      </div>
    </div>
  );
}
