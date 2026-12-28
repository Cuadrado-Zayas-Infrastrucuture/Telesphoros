import { useId } from 'react';
import type { GenomicCheck, GenomicGene } from '@telesphoros/shared-types';
import { GenomicCheckContent } from '@/components/patients/GenomicCheckContent';
import { checkAccent } from '@/lib/medicineList';

/**
 * One drug checked before prescribing, as a card of its own. C2: every word renders the same layout at the same size, with the same left-border
 * treatment, so no word is quieter than the others.
 */
export function GenomicCheckRow({ check, name, genes, combination }: { check: GenomicCheck; name: string; genes: readonly GenomicGene[]; combination: boolean }) {
  const id = useId();
  return (
    <article aria-labelledby={`${id}-name`} className={`flex flex-col gap-2 rounded-lg border border-border bg-panel p-4 ${checkAccent(check)}`}>
      <h4 id={`${id}-name`} className="text-base font-semibold wrap-anywhere">
        {name}
      </h4>
      <GenomicCheckContent check={check} name={name} genes={genes} combination={combination} />
    </article>
  );
}
