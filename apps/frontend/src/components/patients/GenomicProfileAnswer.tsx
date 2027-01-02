import type { ReactNode } from 'react';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import type { GenomicProfileState } from '@/hooks/useGenomicProfile';
import { PROFILE_WORDS } from '@/lib/genomicProfileWords';

/** The profile once it is read; until then, or when it cannot be, the answer stands in this section only and the rest of the page keeps working. */
export function GenomicProfileAnswer({ state, children }: { state: GenomicProfileState; children: (profile: GenomicProfileDto) => ReactNode }) {
  if (state.failed)
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="text-destructive">
          {PROFILE_WORDS.failed}
        </p>
        <Button variant="outline" size="sm" onClick={state.retry}>
          {PROFILE_WORDS.retry}
        </Button>
      </div>
    );
  if (state.read === null) return <ContentSkeleton label={PROFILE_WORDS.loading} variant="message" />;
  if (state.read.kind === 'unavailable') return <p>{PROFILE_WORDS.unavailable}</p>;
  return children(state.read.profile);
}
