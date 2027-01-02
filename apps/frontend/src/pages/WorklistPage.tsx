import { Link } from 'react-router-dom';
import { ArrowUpFromLine } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { CLINICAL_READ_ROLES, FOLLOWUP_READ_ROLES, WRITER_ROLES } from '@/auth/roles';
import { Button } from '@/components/ui/Button';
import { FirstPatientChecklist } from '@/components/workspace/FirstPatientChecklist';
import { HomeFollowups } from '@/components/workspace/HomeFollowups';
import { HomeHeldResults } from '@/components/workspace/HomeHeldResults';
import { HomeKnowledgeUpdates } from '@/components/workspace/HomeKnowledgeUpdates';
import { HomeLabOrders } from '@/components/workspace/HomeLabOrders';
import { HomePatientSearch } from '@/components/workspace/HomePatientSearch';
import { usePageTitle } from '@/hooks/usePageTitle';

/**
 * The signed-in home (spec 049, spec 061 slice 2, made simpler with spec 066): find a patient, then what needs a person, in a fixed order, each
 * section only for the roles that may read it (WL-6), each line opening the page where the work is done. Nothing here ranks, infers or
 * writes (WL-5, WL-8). Results that still need a decision have no list yet, and the page says so rather than let an empty Home imply otherwise.
 */
export default function WorklistPage() {
  usePageTitle('Home');
  const { roles } = useAuth();
  const canRead = roles.some((role) => CLINICAL_READ_ROLES.includes(role));
  const canWrite = roles.some((role) => WRITER_ROLES.includes(role));
  const canFollowUp = roles.some((role) => FOLLOWUP_READ_ROLES.includes(role));
  // The sections read on their own and answer in any order (WL-1). Each is in place from the start with a loading line, so a late answer above
  // never adds a section that was not there (M2).
  return (
    <div className="clinical-worklist flex max-w-5xl flex-col gap-3">
      <div>
        <h1 className="text-3xl leading-tight tracking-tight">What needs you today</h1>
        <p className="mt-1 text-sm text-warning">Synthetic data only. Clinical use not approved.</p>
      </div>
      {canRead && (
        <div className="flex flex-col items-stretch gap-2 rounded-xl border border-divider bg-panel p-3 sm:flex-row sm:items-start sm:gap-4 sm:px-4">
          <HomePatientSearch />
          {canWrite && (
            <Button asChild size="sm" className="min-h-control sm:mt-6">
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
      {canWrite && <p className="text-sm text-muted-foreground">Results that still need a decision are not listed here. Open the patient to see them.</p>}
      {!canRead && <p className="text-sm text-muted-foreground">Your account has no clinical role, so there is no work to show here.</p>}
    </div>
  );
}
