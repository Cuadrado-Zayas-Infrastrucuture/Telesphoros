import { ArrowLeft } from 'lucide-react';
import { type Ref, useId } from 'react';
import type { GenomicGene } from '@telesphoros/shared-types';
import { GenomicCheckContent } from '@/components/patients/GenomicCheckContent';
import { Button } from '@/components/ui/Button';
import { LIST_WORDS } from '@/lib/genomicProfileWords';
import { checkAccent, type Medicine } from '@/lib/medicineList';

/** The open medicine (specs/066 5.3): everything its row says when it stands alone, and on a small screen the way back to the list. */
export function MedicineDetail({
  medicine,
  genes,
  headingRef,
  onBack,
  onSimulateStop,
}: {
  medicine: Medicine;
  genes: readonly GenomicGene[];
  headingRef: Ref<HTMLHeadingElement>;
  onBack: () => void;
  onSimulateStop: (rxcui: string) => void;
}) {
  const id = useId();
  const { check, name } = medicine;
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="ghost" size="sm" className="self-start lg:hidden" onClick={onBack}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {LIST_WORDS.back}
      </Button>
      <article aria-labelledby={`${id}-name`} className={`flex flex-col gap-3 rounded-lg border border-border bg-panel p-4 ${checkAccent(check)}`}>
        <h4 ref={headingRef} tabIndex={-1} id={`${id}-name`} className="text-lg font-semibold wrap-anywhere">
          {name}
        </h4>
        <GenomicCheckContent check={check} name={name} genes={genes} combination={check.combination ?? false} />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="self-start"
          aria-label={`Simulate stopping this: ${name}, in the what-if sandbox (simulation)`}
          onClick={() => onSimulateStop(check.rxcui)}
        >
          Simulate stopping this
        </Button>
      </article>
    </div>
  );
}
