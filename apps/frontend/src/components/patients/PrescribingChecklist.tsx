import { TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import type { GenomicClassPeer, GenomicProfileDto } from '@telesphoros/shared-types';
import { Checkbox } from '@/components/ui/Checkbox';
import type { Medicine } from '@/lib/medicineList';

export function PrescribingChecklist({ medicine, peer, profile }: { medicine: Medicine; peer: GenomicClassPeer | undefined; profile: GenomicProfileDto }) {
  const genes = [...new Set([...medicine.check.results.flatMap((r) => r.genes), ...(peer?.genes ?? [])])];
  const missing = genes.filter((name) => !profile.genes.some((g) => g.gene === name && g.status === 'resolved'));
  const items = [
    [
      'Indication & response',
      peer ? `Confirm the reason for considering ${peer.displayName} in place of ${medicine.name}.` : `Confirm the treatment goal and response to ${medicine.name}.`,
    ],
    ['Genetic evidence', genes.length ? `Check ${genes.join(', ')} against the source reports.` : 'Verify whether a relevant result is available.'],
    ['Medication history', `Reconcile the current list (${profile.medications.length}) with the patient. Check allergies and interactions.`],
    ['Dose & monitoring', 'Review the product label, relevant organ function and monitoring plan.'],
  ] as const;
  const checklistId = useId();
  const [checked, setChecked] = useState<string[]>([]);
  return (
    <fieldset aria-labelledby={`${checklistId}-heading`} className="min-w-0 border-t border-divider">
      <div className="flex flex-wrap items-center justify-between gap-1 pt-3">
        <h4 id={`${checklistId}-heading`} className="font-semibold">
          Advisory checklist
        </h4>
        <span role="status" className="flex items-center gap-2 text-sm font-medium tabular-nums">
          <progress className="review-progress h-1.5 w-20" value={checked.length} max={items.length} aria-label="Advisory items reviewed" />
          {checked.length} of {items.length} reviewed
        </span>
      </div>

      {missing.length > 0 && (
        <div className="mt-2 flex gap-2 rounded-md bg-warning-surface px-3 py-2 text-sm font-medium text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>Missing or unresolved gene findings: {missing.join(', ')}</span>
        </div>
      )}
      <div className="mt-2 grid grid-cols-2 gap-x-2 sm:gap-x-4">
        {items.map(([label], index) => (
          <label
            htmlFor={`${checklistId}-${index}`}
            key={label}
            className="review-choice flex min-h-control cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm font-medium hover:bg-surface has-checked:bg-muted"
          >
            <Checkbox
              id={`${checklistId}-${index}`}
              className="shrink-0"
              aria-describedby={`${checklistId}-description-${index}`}
              checked={checked.includes(label)}
              onChange={() => setChecked((prev) => (prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]))}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
        <details className="open:w-full">
          <summary className="min-h-control cursor-pointer py-3 font-medium text-primary">What to check</summary>
          <dl className="grid gap-2 pb-3 sm:grid-cols-2">
            {items.map(([label, detail], index) => (
              <div key={label}>
                <dt className="font-semibold">{label}</dt>
                <dd id={`${checklistId}-description-${index}`} className="text-muted-foreground">
                  {detail}
                </dd>
              </div>
            ))}
          </dl>
        </details>
        <p className="text-muted-foreground">Resets on switch or exit.</p>
      </div>
    </fieldset>
  );
}
