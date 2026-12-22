import { GenomicProfileAnswer } from '@/components/patients/GenomicProfileAnswer';
import { GenomicProfileBody } from '@/components/patients/GenomicProfileBody';
import { GlossaryListButton } from '@/components/patients/GlossaryListButton';
import type { GenomicProfileState } from '@/hooks/useGenomicProfile';
import { PROFILE_WORDS } from '@/lib/genomicProfileWords';

/**
 * Spec 044 slice B, laid out by specs/066 5.2 and 5.3: the patient's medications checked against their genomic results, first on the patient's
 * page. Every part answers in place when the route is not served (503) or fails, and the rest of the page keeps working. Reads only: nothing on
 * this screen is saved. Its words open the glossary of the page around it.
 */
export function GenomicProfileSection({
  patientId,
  state,
  visible = true,
  showResults = false,
}: {
  patientId: string;
  state: GenomicProfileState;
  /** Whether this section is on screen: what other people may have changed is read again when it comes back into view. */
  visible?: boolean;
  /** Whether this person may open the stored results: only then are the results no listed medication accounts for shown, each linking to its own. */
  showResults?: boolean;
}) {
  return (
    <section aria-labelledby="genomic-profile-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <h2 id="genomic-profile-heading" className="text-lg font-semibold">
            {PROFILE_WORDS.heading}
          </h2>
          <GlossaryListButton />
        </div>
        <p className="text-sm text-muted-foreground">{PROFILE_WORDS.intro}</p>
      </div>
      <GenomicProfileAnswer state={state}>
        {(profile) => <GenomicProfileBody profile={profile} patientId={patientId} visible={visible} showResults={showResults} />}
      </GenomicProfileAnswer>
    </section>
  );
}
