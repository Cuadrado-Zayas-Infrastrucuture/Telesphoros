import { RefreshCw } from 'lucide-react';
import type { Paginated, PatientDto } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';

/** Page status, refresh and previous/next for the upload page's patient list. */
export function PatientPaging({
  patients,
  loading,
  error,
  busy,
  onPage,
}: {
  patients: Paginated<PatientDto> | null;
  loading: boolean;
  error: string | null;
  busy: boolean;
  onPage: (page: number) => void;
}) {
  // Until the first page answers, the row is drawn as a list with several pages has it: the page line's place is held and Previous and Next show
  // switched off. It was one button tall while loading and up to three rows tall after, which pushed the rest of the form down.
  const first = patients === null && !error;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      {!error && (first || (patients && patients.meta.total > 0)) && (
        <p role="status" className="min-h-5 text-sm text-muted-foreground tabular-nums">
          {patients ? `Patient page ${patients.meta.page} of ${patients.meta.totalPages}` : ''}
        </p>
      )}
      <div className="-ml-3 flex flex-wrap gap-1 sm:ml-0">
        {!error && (
          <Button type="button" variant="ghost" size="sm" disabled={loading || busy} onClick={() => onPage(patients?.meta.page ?? 1)}>
            <RefreshCw aria-hidden="true" className="size-4 shrink-0" />
            Refresh patients
          </Button>
        )}
        {(first || (patients && patients.meta.totalPages > 1)) && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loading || busy || !patients || patients.meta.page <= 1}
              onClick={() => patients && onPage(patients.meta.page - 1)}
            >
              Previous patients
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loading || busy || !patients || patients.meta.page >= patients.meta.totalPages}
              onClick={() => patients && onPage(patients.meta.page + 1)}
            >
              Next patients
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
