import { RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import type { Paginated, PaginationMeta, PatientDto } from '@telesphoros/shared-types';
import { PaginationControls } from '@/components/PaginationControls';
import { Tooltip } from '@/components/arc/Tooltip';
import { Button } from '@/components/ui/Button';
import { NativeSelect } from '@/components/ui/NativeSelect';

/** Filter the reports by patient: the menu, its refresh and clear buttons, and the pager for patient options. */
export function PatientFilter({
  value,
  chosen,
  patients,
  meta,
  loading,
  error,
  onSelect,
  onRefresh,
  onClear,
  onPage,
}: {
  value: string;
  /** The patient chosen earlier, kept in the menu while the loaded page of options does not list it. */
  chosen: PatientDto | null;
  patients: Paginated<PatientDto> | null;
  meta: PaginationMeta;
  loading: boolean;
  error: string | null;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  onClear: () => void;
  onPage: (page: number) => void;
}) {
  // Keep the same status and controls through the first response and later refreshes.
  const showPager = loading || meta.totalPages > 1 || !!patients?.meta.total;
  return (
    <div className="flex flex-col gap-2 bg-background px-4 py-4 sm:px-5">
      <label htmlFor="patient-filter" className="flex items-center gap-2 text-sm font-medium">
        <SlidersHorizontal aria-hidden="true" className="size-4" />
        Filter by patient
      </label>
      <div className="flex min-w-0 items-center gap-2">
        <NativeSelect id="patient-filter" className="min-w-0 flex-1" value={value} disabled={loading} onChange={(event) => onSelect(event.target.value)}>
          <option value="">All patients</option>
          {chosen && !patients?.data.some((patient) => patient.id === chosen.id) && <option value={chosen.id}>{chosen.label}</option>}
          {patients?.data.map((patient) => (
            <option key={patient.id} value={patient.id}>
              {patient.label}
            </option>
          ))}
        </NativeSelect>
        {/* Icon buttons, each with its name in a tooltip on hover and on keyboard focus (specs/042 D6). */}
        {/* Keep both controls mounted so choosing a patient does not resize the select. */}
        <Tooltip label="Clear patient filter">
          <Button
            variant="outline"
            size="sm"
            aria-label="Clear patient filter"
            aria-disabled={!value}
            className="shrink-0 px-0"
            onClick={() => {
              if (value) onClear();
            }}
          >
            <X aria-hidden="true" className="size-4 shrink-0" />
          </Button>
        </Tooltip>
        <Tooltip label="Refresh patient options">
          <Button
            variant="outline"
            size="sm"
            aria-label="Refresh patient options"
            aria-disabled={loading}
            className="shrink-0 px-0"
            onClick={() => {
              if (!loading) onRefresh();
            }}
          >
            <RefreshCw aria-hidden="true" className="size-4 shrink-0" />
          </Button>
        </Tooltip>
      </div>
      {!showPager && (
        <p role="status" className="text-xs text-muted-foreground">
          {patients ? 'No patient options available.' : 'Patient options unavailable.'}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {showPager && (
        <PaginationControls
          compact
          label="Patient"
          meta={meta}
          busy={loading}
          preserveFocus
          statusMessage={loading ? 'Loading patient options…' : error ? 'Patient page unavailable.' : `Patient options: page ${meta.page} of ${meta.totalPages}.`}
          onPage={onPage}
        />
      )}
    </div>
  );
}
