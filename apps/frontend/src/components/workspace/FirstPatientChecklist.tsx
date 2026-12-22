import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useWorkspacePatients } from '@/hooks/useWorkspacePatients';
import { readWorklistChecklistDismissed, writeWorklistChecklistDismissed } from '@/lib/worklistChecklistPreference';

/**
 * Four steps, in order, for an account with no patients yet. Each step links to the page where it happens; the last two happen on a
 * patient's page, once a patient is added. Dismissed once, it stays dismissed in this browser, like the sidebar state, and a "Get
 * started" button brings it back. Once there is a patient, neither shows: Home then has work or a patient to find instead.
 */
export function FirstPatientChecklist({ canWrite }: { canWrite: boolean }) {
  const { patients, loading, error, hasMore } = useWorkspacePatients();
  const [dismissed, setDismissed] = useState(() => readWorklistChecklistDismissed());
  const [reopened, setReopened] = useState(false);
  if (loading || error || patients === null) return null;
  if (patients.length > 0 || hasMore) return null;
  if (dismissed && !reopened)
    return (
      <div>
        <Button type="button" variant="ghost" size="sm" className="min-h-control" onClick={() => setReopened(true)}>
          Get started
        </Button>
      </div>
    );
  const step = (to: string, label: string, needsWriter: boolean) =>
    canWrite || !needsWriter ? (
      <Link className="font-medium text-primary underline-offset-2 hover:underline" to={to}>
        {label}
      </Link>
    ) : (
      <span>
        {label} <span className="text-muted-foreground">(a clinician adds the patient)</span>
      </span>
    );
  return (
    <section aria-labelledby="first-patient-checklist-heading" className="flex flex-col gap-2 rounded-lg border border-divider bg-panel px-4 py-4">
      <div className="flex items-start justify-between gap-2">
        <h2 id="first-patient-checklist-heading" className="font-medium">
          Get started with your first patient
        </h2>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Dismiss the first-patient checklist"
          onClick={() => {
            writeWorklistChecklistDismissed(true);
            setDismissed(true);
            setReopened(false);
          }}
        >
          Dismiss
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">Four steps, in order. The last two happen on a patient’s page, once a patient is added.</p>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
        <li>{step('/patients/new', 'Add your first patient', true)}</li>
        <li>{step('/reports/upload', 'Attach a report', true)}</li>
        <li>{step('/patients', 'Record medications, then check them', false)}</li>
        <li>{step('/patients', 'Record a decision', false)}</li>
      </ol>
    </section>
  );
}
