import { type ReactNode, type Ref, useId } from 'react';
import type { GenomicGene } from '@telesphoros/shared-types';
import { GenomicCheckContent } from '@/components/patients/GenomicCheckContent';
import { Button } from '@/components/ui/Button';
import { checkAccent, type Medicine } from '@/lib/medicineList';

/** The open medicine (specs/066 5.3): everything its row says when it stands alone. */
export function MedicineDetail({
  medicine,
  beforeActions,
  genes,
  headingRef,
  onSimulateStop,
}: {
  medicine: Medicine;
  beforeActions: ReactNode;
  genes: readonly GenomicGene[];
  headingRef: Ref<HTMLHeadingElement>;
  onSimulateStop: (rxcui: string) => void;
}) {
  const id = useId();
  const { check, name } = medicine;
  return (
    <article aria-labelledby={`${id}-name`} className={`flex flex-col gap-2 rounded-lg border border-divider bg-panel p-4 ${checkAccent(check)}`}>
      <h4 ref={headingRef} tabIndex={-1} id={`${id}-name`} className="patient-reveal scroll-mt-20 text-xl font-semibold wrap-anywhere">
        {name}
      </h4>
      <GenomicCheckContent beforeActions={beforeActions} review check={check} name={name} genes={genes} combination={check.combination ?? false} />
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
  );
}
