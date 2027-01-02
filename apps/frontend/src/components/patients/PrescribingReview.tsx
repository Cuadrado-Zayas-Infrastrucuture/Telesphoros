import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { GenomicClassComparison, GenomicProfileDto } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { CLASS_MATRIX_WORDS } from '@/lib/genomicProfileWords';
import type { Medicine } from '@/lib/medicineList';
import { checkWordLabel } from '@/lib/resultStatus';
import { PrescribingChecklist } from './PrescribingChecklist';
import { GenomicCheckContent } from './GenomicCheckContent';
import { GenomicClassPeerRow } from './GenomicClassPeerRow';
import { GenomicDecisionControl } from './GenomicDecisionControl';

// Use only the server's curated classes and confirmed report checks. No name matching or ranking.
export function comparisonGroups(profile: GenomicProfileDto, medicine: Medicine) {
  const active = new Set(profile.medications.map((m) => m.rxcui));
  return (profile.classComparisons ?? [])
    .filter((group) => group.activeMedicationRxcuis.includes(medicine.check.rxcui))
    .map((group) => ({
      ...group,
      peers: group.peers.filter(
        (peer) =>
          !peer.isActiveMedication &&
          !active.has(peer.rxcui) &&
          (peer.check ? peer.evaluatedInStoredReports && peer.check.rxcui === peer.rxcui && peer.check.results.length > 0 : !peer.evaluatedInStoredReports),
      ),
    }))
    .filter((group) => group.peers.length > 0);
}

export function PrescribingReview({
  profile,
  medicine,
  groups,
  canReview,
  onBack,
}: {
  profile: GenomicProfileDto;
  medicine: Medicine;
  groups: GenomicClassComparison[];
  canReview: boolean;
  onBack: () => void;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [selection, setSelection] = useState<{ groupId: string; rxcui: string } | null>(null);
  const group = groups.find((g) => g.id === selection?.groupId);
  const peer = group?.peers.find((p) => p.rxcui === selection?.rxcui);
  const { check, name } = medicine;
  const shown = check.results.filter((r) => r.outcome === 'shown');
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  return (
    <section aria-labelledby={id} className="patient-reveal flex min-w-0 flex-col gap-3 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 ref={heading} id={id} tabIndex={-1} className="scroll-mt-16 text-xl font-semibold">
          Prescribing review
        </h3>
        <Button size="sm" variant="ghost" onClick={onBack} aria-label="Back to medication">
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span>
            Back<span className="max-sm:sr-only"> to medication</span>
          </span>
        </Button>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
        <article aria-labelledby={id + '-drug'} className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h4 id={id + '-drug'} className="text-lg font-semibold">
              {name}
            </h4>
            <span className="text-sm text-muted-foreground">Current medication</span>
          </div>
          <GenomicCheckContent review comparison={canReview ? 'review' : 'read-only'} check={check} name={name} genes={profile.genes} combination={check.combination ?? false} />
        </article>
        <div className="flex min-w-0 flex-col gap-1 border-t border-divider pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
          <h4 className="text-base font-semibold">Compare alternatives</h4>
          {groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No other medication is available to compare in the listed classes for {name}. Use the separate drug check to look up another option.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">A shared drug class does not establish suitability.</p>
              {groups.map((g) => (
                <div key={g.id} className="flex flex-col gap-1">
                  <details className="text-sm">
                    <summary className="min-h-control cursor-pointer py-3 font-medium text-primary">{g.label}</summary>
                    <p className="pb-2 text-muted-foreground">
                      {CLASS_MATRIX_WORDS.sourcePrefix} {g.sourceCitation}
                    </p>
                  </details>
                  <div className="divide-y divide-divider">
                    {g.peers.map((p) => {
                      const selected = g === group && p === peer;
                      const held = p.check?.results.some((r) => r.outcome === 'held');
                      return (
                        <div key={p.rxcui}>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-expanded={selected}
                            className="h-auto min-h-control w-full justify-between border border-divider bg-panel py-2.5 text-left whitespace-normal aria-expanded:border-primary aria-expanded:bg-muted"
                            onClick={() => setSelection(selected ? null : { groupId: g.id, rxcui: p.rxcui })}
                          >
                            <span className="min-w-0 text-base wrap-anywhere">{p.displayName}</span>
                            {!selected && (
                              <span className={`ml-auto text-right font-medium ${held ? 'text-warning' : 'text-muted-foreground'}`}>
                                {p.check ? checkWordLabel(p.check) : 'Not evaluated'}
                                {held && p.check?.word !== 'held' && ' / On hold'}
                              </span>
                            )}
                            <ChevronRight aria-hidden="true" className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${selected ? 'rotate-90' : ''}`} />
                          </Button>
                          {selected && (
                            <ul className="patient-reveal">
                              <GenomicClassPeerRow peer={p} genes={profile.genes} modifiersLoaded={profile.modifierLists?.loaded === true} comparison />
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      <PrescribingChecklist key={JSON.stringify(selection)} medicine={medicine} peer={peer} profile={profile} />
      {canReview && shown.length === 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider pt-3">
          <p className="text-sm">
            Decision for <strong>{name}</strong>
          </p>
          <GenomicDecisionControl primary resultId={shown[0]!.resultId} />
        </div>
      )}
    </section>
  );
}
