import { ArrowLeft, ChevronRight, Columns2, Pill } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { GenomicClassComparison, GenomicProfileDto } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { CLASS_MATRIX_WORDS } from '@/lib/genomicProfileWords';
import { checkAccent, type Medicine } from '@/lib/medicineList';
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
        <Button size="sm" variant="outline" onClick={onBack}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to medication
        </Button>
      </div>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <article aria-labelledby={id + '-drug'} className={`flex min-w-0 flex-col gap-2 rounded-xl border border-divider bg-panel p-3 sm:p-4 ${checkAccent(check)}`}>
          <p className="flex items-center gap-2 border-b border-divider pb-2 text-sm font-semibold">
            <Pill className="size-4 text-primary" aria-hidden="true" />
            Current medication
          </p>
          <h4 id={id + '-drug'} className="text-lg font-semibold">
            {name}
          </h4>
          <GenomicCheckContent review comparison={canReview ? 'review' : 'read-only'} check={check} name={name} genes={profile.genes} combination={check.combination ?? false} />
        </article>
        <div className="flex min-w-0 flex-col gap-2">
          <h4 className="flex items-center gap-2 text-lg font-semibold">
            <Columns2 className="size-5 text-primary" aria-hidden="true" />
            Compare alternatives
          </h4>
          {groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No other medication is available to compare in the listed classes for {name}. Use the separate drug check to look up another option.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">Choose a drug to inspect its evidence. Class membership alone does not establish suitability.</p>
              {groups.map((g) => (
                <div key={g.id} className="flex flex-col gap-1">
                  <p className="text-sm font-medium">{g.label}</p>
                  <div className="divide-y divide-divider rounded-lg border border-divider bg-panel">
                    {g.peers.map((p) => {
                      const selected = g === group && p === peer;
                      const held = p.check?.results.some((r) => r.outcome === 'held');
                      return (
                        <Button
                          key={p.rxcui}
                          size="sm"
                          variant="ghost"
                          aria-pressed={selected}
                          className="h-auto min-h-control w-full justify-between border border-transparent py-2.5 text-left whitespace-normal aria-pressed:border-primary aria-pressed:bg-muted"
                          onClick={() => setSelection(selected ? null : { groupId: g.id, rxcui: p.rxcui })}
                        >
                          <span className="min-w-0 text-base wrap-anywhere">{p.displayName}</span>
                          <span className={`ml-auto text-right font-medium ${held ? 'text-warning' : 'text-muted-foreground'}`}>
                            {p.check ? checkWordLabel(p.check) : 'Not evaluated'}
                            {held && p.check?.word !== 'held' && ' / On hold'}
                          </span>
                          <ChevronRight aria-hidden="true" className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${selected ? 'rotate-90' : ''}`} />
                        </Button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {CLASS_MATRIX_WORDS.sourcePrefix} {g.sourceCitation}
                  </p>
                </div>
              ))}
              {peer && (
                <ul key={peer.rxcui} className="patient-reveal">
                  <GenomicClassPeerRow peer={peer} genes={profile.genes} modifiersLoaded={profile.modifierLists?.loaded === true} comparison />
                </ul>
              )}
            </>
          )}
        </div>
      </div>
      <PrescribingChecklist key={JSON.stringify(selection)} medicine={medicine} peer={peer} profile={profile} />
      {canReview && shown.length === 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-divider bg-panel p-3">
          <p className="text-sm">
            Document the result for <strong>{name}</strong>
          </p>
          <GenomicDecisionControl primary resultId={shown[0]!.resultId} />
        </div>
      )}
    </section>
  );
}
