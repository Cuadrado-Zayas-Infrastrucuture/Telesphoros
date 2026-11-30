import { useState } from 'react';
import type { GenomicCheck, GenomicProfileDto } from '@telesphoros/shared-types';
import { GenomicCheckRow } from '@/components/patients/GenomicCheckRow';
import { GenomicDrugCheck } from '@/components/patients/GenomicDrugCheck';
import { GenomicGeneCards } from '@/components/patients/GenomicGeneCards';
import { Button } from '@/components/ui/Button';
import { InfoButton } from '@/components/ui/InfoButton';
import { drugName, isCombination } from '@/lib/genomicProfileDrugs';
import { awaitingLine, coverageLine, NOTICE_WORDS, PROFILE_WORDS, summaryLine, untestedGenes, WORD_LABELS } from '@/lib/genomicProfileWords';

type MedicationFilter = 'all' | 'review' | 'held' | 'other';

function matchesFilter(check: GenomicCheck, filter: MedicationFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'review') return check.word === 'review';
  if (filter === 'held') return check.word === 'held';
  return check.word === 'no-recommendation' || check.word === 'no-guideline-loaded';
}

/**
 * The loaded profile, in the order of decision B-D1. Under the medications heading, one line always says what the medication check covers,
 * or that it is not running yet (spec 045 N3-D2), so a row with no notice never reads as "no interaction"; the ⓘ gives the full text.
 */
export function GenomicProfileBody({ profile, patientId }: { profile: GenomicProfileDto; patientId: string }) {
  const awaiting = awaitingLine(profile.awaitingLinkReview.length);
  const [about, setAbout] = useState(false);
  const [filter, setFilter] = useState<MedicationFilter>('all');
  const total = profile.medications.length;
  const reviewCount = profile.medications.filter((check) => check.word === 'review').length;
  const heldCount = profile.medications.filter((check) => check.word === 'held').length;
  const otherCount = total - reviewCount - heldCount;
  const visible = profile.medications.filter((check) => matchesFilter(check, filter));
  const filterChoices: { key: MedicationFilter; label: string }[] = [
    { key: 'all', label: `All (${total})` },
    { key: 'review', label: `${WORD_LABELS.review} (${reviewCount})` },
    { key: 'held', label: `${WORD_LABELS.held} (${heldCount})` },
    { key: 'other', label: `Other (${otherCount})` },
  ];
  return (
    <div className="flex flex-col gap-6">
      <p className="rounded-lg bg-muted px-3 py-2 font-medium">{summaryLine(profile)}</p>
      {awaiting && (
        <p role="status" className="rounded-lg bg-warning-surface px-3 py-2 text-sm">
          {awaiting}
        </p>
      )}
      {profile.capped && <p className="text-sm font-medium text-warning">{PROFILE_WORDS.capped}</p>}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <h3 id="genomic-medications-heading" className="font-semibold">
              {PROFILE_WORDS.medicationsHeading}
            </h3>
            <InfoButton label={NOTICE_WORDS.aboutLabel} open={about} controls="genomic-medications-about" onToggle={() => setAbout((value) => !value)} />
          </div>
          <p className="text-sm text-muted-foreground">{coverageLine(profile)}</p>
          {about && (
            <p id="genomic-medications-about" className="text-sm text-muted-foreground">
              {NOTICE_WORDS.about}
            </p>
          )}
        </div>
        {total > 0 && (
          <div role="group" aria-label="Filter checked medications" className="flex flex-wrap gap-2">
            {filterChoices.map((choice) => (
              <Button
                key={choice.key}
                type="button"
                size="sm"
                variant={filter === choice.key ? 'default' : 'outline'}
                aria-pressed={filter === choice.key}
                onClick={() => setFilter(choice.key)}
              >
                {choice.label}
              </Button>
            ))}
          </div>
        )}
        {total === 0 ? (
          <p className="text-sm">{PROFILE_WORDS.noMedications}</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-muted-foreground">No current medications match this filter.</p>
        ) : (
          visible.map((check, index) => (
            <GenomicCheckRow
              key={`${check.rxcui}-${index}`}
              check={check}
              name={check.name ?? drugName(check.rxcui) ?? check.rxcui}
              genes={profile.genes}
              combination={isCombination(check.rxcui)}
            />
          ))
        )}
      </div>
      <GenomicDrugCheck patientId={patientId} />
      <GenomicGeneCards genes={profile.genes} untested={untestedGenes(profile)} />
    </div>
  );
}
