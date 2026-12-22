import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { awaitingLine, PROFILE_WORDS } from '@/lib/genomicProfileWords';

/** What the profile leaves out: reports whose patient link is not confirmed, and reports beyond the read's limit. Above anything built from it. */
export function GenomicProfileNotices({ profile }: { profile: GenomicProfileDto }) {
  const awaiting = awaitingLine(profile.awaitingLinkReview.length);
  return (
    <>
      {awaiting && (
        <p role="status" className="rounded-lg bg-warning-surface px-3 py-2 text-sm">
          {awaiting}
        </p>
      )}
      {profile.capped && <p className="text-sm font-medium text-warning">{PROFILE_WORDS.capped}</p>}
    </>
  );
}
