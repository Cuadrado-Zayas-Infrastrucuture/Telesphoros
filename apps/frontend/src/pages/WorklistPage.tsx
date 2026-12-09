import { Link } from 'react-router-dom';
import { ArrowUpFromLine, Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { CLINICAL_READ_ROLES, FOLLOWUP_READ_ROLES, WRITER_ROLES } from '@/auth/roles';
import { Button } from '@/components/ui/Button';
import { HomeFollowups } from '@/components/workspace/HomeFollowups';
import { HomeHeldResults } from '@/components/workspace/HomeHeldResults';
import { HomeKnowledgeUpdates } from '@/components/workspace/HomeKnowledgeUpdates';
import { HomeLabOrders } from '@/components/workspace/HomeLabOrders';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useWorkspacePatients } from '@/hooks/useWorkspacePatients';
import { readWorklistChecklistDismissed, writeWorklistChecklistDismissed } from '@/lib/worklistChecklistPreference';

/**
 * Four steps, in order, for an account with no patients yet. Each step links to the page where it happens; the last two happen on a
 * patient's page, once a patient is added. Dismissed once, it stays dismissed in this browser, like the sidebar state.
 */
function FirstPatientChecklist({ canWrite }: { canWrite: boolean }) {
  const { patients, loading, error, hasMore } = useWorkspacePatients();
  const [dismissed, setDismissed] = useState(() => readWorklistChecklistDismissed());
  if (dismissed || loading || error || patients === null || patients.length > 0 || hasMore) return null;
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
          }}
        >
          Dismiss
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">Four steps, in order. The last two happen on a patient’s page, once a patient is added.</p>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
        <li>{step('/patients/new', 'Add your first patient', true)}</li>
        <li>{step('/reports/upload', 'Attach a report', true)}</li>
        <li>{step('/patients', 'Run a drug check', false)}</li>
        <li>{step('/patients', 'Record a decision', false)}</li>
      </ol>
    </section>
  );
}

/**
 * The signed-in home (spec 049, direction plan A1; spec 061 slice 2): what needs a person, in a fixed order, each section only for the roles that may read it
 * (WL-6), each line opening the page where the work is done. Quick actions first. Nothing here ranks, infers or writes (WL-5, WL-8).
 */
export default function WorklistPage() {
  usePageTitle('Home');
  const { roles } = useAuth();
  const canRead = roles.some((role) => CLINICAL_READ_ROLES.includes(role));
  const canWrite = roles.some((role) => WRITER_ROLES.includes(role));
  const canFollowUp = roles.some((role) => FOLLOWUP_READ_ROLES.includes(role));
  // The sections read on their own and answer in any order (WL-1). Every section renders in place from the start — its heading and a loading
  // line — and fills in when its own read lands, so a late answer above never pushes a section below it down the page while it is being read.
  // Held results used to stay hidden until Follow-ups had settled, with an 8-second backstop; the reveal moved everything below it at once.
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-3xl leading-tight tracking-tight">Your worklist</h1>
        <p className="mt-1 text-sm text-pretty text-muted-foreground">What needs you today. Open a line to work on it. Synthetic data only.</p>
      </div>
      {canRead && (
        <div role="group" aria-label="Start here" className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="min-h-control">
            <Link to="/patients">
              <Search aria-hidden="true" className="size-4" />
              Find a patient
            </Link>
          </Button>
          {canWrite && (
            <Button asChild variant="outline" className="min-h-control">
              <Link to="/patients/new">
                <UserPlus aria-hidden="true" className="size-4" />
                Add a patient
              </Link>
            </Button>
          )}
          {canWrite && (
            <Button asChild variant="outline" className="min-h-control">
              <Link to="/reports/upload">
                <ArrowUpFromLine aria-hidden="true" className="size-4" />
                Attach a report
              </Link>
            </Button>
          )}
        </div>
      )}
      {canFollowUp && <HomeFollowups />}
      {canRead && <FirstPatientChecklist canWrite={canWrite} />}
      {canRead && (
        <>
          <HomeHeldResults />
          <HomeKnowledgeUpdates />
          {canFollowUp && <HomeLabOrders />}
        </>
      )}
      {!canRead && <p className="text-sm text-muted-foreground">Your account has no clinical role, so there is no work to show here.</p>}
    </div>
  );
}
