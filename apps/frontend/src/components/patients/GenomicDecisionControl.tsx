import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { DECISION_WORDS } from '@/lib/genomicProfileWords';
import { useRecordingHeld } from '@/lib/patientIdentity';

/**
 * Spec 044 D9 and slice B part 2 (B2-D4): "Record a decision" under a result's evidence. It is a link to this result in the
 * patient's results list (`?result=`), where the decision form spec 006 tested already is: a decision is recorded in one place
 * only, in every environment that shows results — the synthetic staging included, where decisions document intent only.
 * Nothing is written from the profile. While the patient's identity could not be read, it is not shown: it leads to the
 * results, which wait for the identity (docs/design/plans/patient-page-identity-outage.md, B-D3). `primary` is the open medicine's main action;
 * `which` tells one of several recommendations from another.
 */
export function GenomicDecisionControl({ resultId, primary = false, which }: { resultId: string; primary?: boolean; which?: string }) {
  const held = useRecordingHeld();
  if (held) return null;
  return (
    <div>
      <Button asChild variant={primary ? 'default' : 'outline'} size="sm">
        <Link to={{ search: `?result=${encodeURIComponent(resultId)}` }} onClick={showResults}>
          {which ? `${DECISION_WORDS.recordHere} ${which}` : DECISION_WORDS.recordHere}
        </Link>
      </Button>
    </div>
  );
}

// The results list opens the named result when it is read again; bring it into view.
export function showResults() {
  requestAnimationFrame(() => document.getElementById('patient-results')?.scrollIntoView?.({ block: 'start' }));
}
