import { Skeleton } from '@/components/ui/Skeleton';

export function HomeLoading({ label }: { label: string }) {
  return (
    <div className="flex min-h-control items-center gap-3">
      <p role="status" className="text-muted-foreground">
        {label}
      </p>
      <Skeleton className="h-4 max-w-56 flex-1" />
    </div>
  );
}
