import { GenomicGeneCoverageView } from '@/components/patients/GenomicGeneCoverageView';
import { GenomicProfileAnswer } from '@/components/patients/GenomicProfileAnswer';
import { GenomicProfileNotices } from '@/components/patients/GenomicProfileNotices';
import { GlossaryListButton } from '@/components/patients/GlossaryListButton';
import type { GenomicProfileState } from '@/hooks/useGenomicProfile';
import { PROFILE_WORDS, VIEW_WORDS } from '@/lib/genomicProfileWords';

/** The Genes tab (specs/066 5.1): what each confirmed report says of each gene, and which medications rest on it. Reads only. */
export function GenomicGenesSection({ state }: { state: GenomicProfileState }) {
  return (
    <section aria-labelledby="patient-genes-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <h2 id="patient-genes-heading" className="text-lg font-semibold">
            {VIEW_WORDS.genesHeading}
          </h2>
          <GlossaryListButton />
        </div>
        <p className="text-sm text-muted-foreground">{PROFILE_WORDS.intro}</p>
      </div>
      <GenomicProfileAnswer state={state}>
        {(profile) => (
          <div className="flex flex-col gap-6">
            <GenomicProfileNotices profile={profile} />
            <GenomicGeneCoverageView profile={profile} />
          </div>
        )}
      </GenomicProfileAnswer>
    </section>
  );
}
