import { useState } from 'react';
import type { GenomicClassComparison, GenomicProfileDto } from '@telesphoros/shared-types';
import { GenomicClassPeerRow } from '@/components/patients/GenomicClassPeerRow';
import { Button } from '@/components/ui/Button';
import { CLASS_MATRIX_WORDS } from '@/lib/genomicProfileWords';

function classButtonLabel(group: GenomicClassComparison): string {
  if (group.activeMedicationRxcuis.length === 0) return group.label;
  const activePeers = group.peers.filter((peer) => peer.isActiveMedication);
  const held = activePeers.filter((peer) => peer.check?.word === 'held').length;
  const review = activePeers.filter((peer) => peer.check?.word === 'review').length;
  const counts: string[] = [];
  if (held > 0) counts.push(`${held} held`);
  if (review > 0) counts.push(`${review} to review`);
  if (counts.length === 0) counts.push(`${group.activeMedicationRxcuis.length} active`);
  return `${group.label} · ${counts.join(', ')}`;
}

/**
 * Spec 056 Slice 3: `By clinical class` comparison matrix. Prioritizes classes containing the patient's current medications, lets clinicians
 * optionally explore other curated PGx classes, and compares peer drugs deterministically using stored confirmed reports only.
 */
export function GenomicClassMatrix({ profile }: { profile: GenomicProfileDto }) {
  const groups = profile.classComparisons ?? [];
  const activeGroups = groups.filter((group) => group.activeMedicationRxcuis.length > 0);
  const otherGroups = groups.filter((group) => group.activeMedicationRxcuis.length === 0);
  const [selectedId, setSelectedId] = useState<string>(() => activeGroups[0]?.id ?? groups[0]?.id ?? '');
  const [showOther, setShowOther] = useState<boolean>(activeGroups.length === 0);

  if (groups.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <h3 id="genomic-class-matrix-heading" className="font-semibold">
          {CLASS_MATRIX_WORDS.heading}
        </h3>
        <p className="text-sm text-muted-foreground">{CLASS_MATRIX_WORDS.empty}</p>
      </div>
    );
  }

  const selected = groups.find((group) => group.id === selectedId) ?? activeGroups[0] ?? groups[0]!;
  const modifiersLoaded = profile.modifierLists?.loaded === true;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="genomic-class-matrix-heading" className="font-semibold">
          {CLASS_MATRIX_WORDS.heading}
        </h3>
        <p className="text-sm text-muted-foreground">{CLASS_MATRIX_WORDS.intro}</p>
      </div>

      {activeGroups.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-foreground">{CLASS_MATRIX_WORDS.activeClassesHeading}</p>
          <div role="group" aria-label={CLASS_MATRIX_WORDS.activeClassesHeading} className="flex flex-wrap gap-2">
            {activeGroups.map((group) => (
              <Button
                key={group.id}
                type="button"
                size="sm"
                variant={selected.id === group.id ? 'default' : 'outline'}
                aria-pressed={selected.id === group.id}
                onClick={() => setSelectedId(group.id)}
              >
                {classButtonLabel(group)}
              </Button>
            ))}
          </div>
        </div>
      )}

      {otherGroups.length > 0 && (
        <div className="flex flex-col items-start gap-2">
          {activeGroups.length > 0 && (
            <Button type="button" size="sm" variant="outline" aria-expanded={showOther} onClick={() => setShowOther((value) => !value)}>
              {showOther ? CLASS_MATRIX_WORDS.hideOtherClasses : `${CLASS_MATRIX_WORDS.exploreOtherClasses} (${otherGroups.length})`}
            </Button>
          )}
          {showOther && (
            <div role="group" aria-label={CLASS_MATRIX_WORDS.allClassesHeading} className="flex flex-wrap gap-2">
              {otherGroups.map((group) => (
                <Button
                  key={group.id}
                  type="button"
                  size="sm"
                  variant={selected.id === group.id ? 'default' : 'outline'}
                  aria-pressed={selected.id === group.id}
                  onClick={() => setSelectedId(group.id)}
                >
                  {group.label}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-lg border border-divider bg-surface p-4">
        <div className="flex flex-col gap-1">
          <h4 className="font-semibold">
            {selected.label}
            {selected.atcPrefix ? ` (${selected.atcPrefix})` : ''}
          </h4>
          <p className="text-xs text-muted-foreground">
            {CLASS_MATRIX_WORDS.sourcePrefix} {selected.sourceCitation}
          </p>
        </div>

        <ul className="flex flex-col gap-3">
          {selected.peers.map((peer) => (
            <GenomicClassPeerRow key={peer.rxcui} peer={peer} genes={profile.genes} modifiersLoaded={modifiersLoaded} />
          ))}
        </ul>
      </div>
    </div>
  );
}
