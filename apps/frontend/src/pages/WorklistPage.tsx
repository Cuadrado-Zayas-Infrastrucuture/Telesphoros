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
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h1 className="text-2xl leading-tight tracking-tight">What needs you today</h1>
        <p className="text-sm text-warning">Synthetic data only. Clinical use not approved.</p>
      </div>
      {canRead && (
        <div className="flex items-start gap-2 sm:gap-3">
          <HomePatientSearch />
          {canWrite && (
            <Button asChild size="sm" className="min-h-control max-sm:px-2">
              <Link to="/reports/upload" aria-label="Attach a report">
                <ArrowUpFromLine aria-hidden="true" className="size-4" />
                <span>
                  Attach<span className="max-sm:sr-only"> a report</span>
                </span>
              </Link>
            </Button>
          )}
        </div>
      )}
      {canRead || canFollowUp ? (
        <div className="divide-y divide-divider rounded-xl border border-divider bg-panel px-3 sm:px-5">
          {canFollowUp && <HomeFollowups />}
          {canRead && <FirstPatientChecklist canWrite={canWrite} />}
          {canRead && (
            <>
              <HomeHeldResults />
              <HomeKnowledgeUpdates />
              {canFollowUp && <HomeLabOrders />}
            </>
          )}
        </div>
      ) : null}
      {canWrite && <p className="text-sm text-muted-foreground">Pending decisions appear only in patient charts.</p>}
      {!canRead && <p className="text-sm text-muted-foreground">Your account has no clinical role, so there is no work to show here.</p>}
    </div>
  );
}
