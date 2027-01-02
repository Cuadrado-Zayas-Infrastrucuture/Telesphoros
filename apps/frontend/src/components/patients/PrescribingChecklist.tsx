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
      'Indication and prior response',
      peer ? `Confirm the reason for considering ${peer.displayName} in place of ${medicine.name}.` : `Confirm the treatment goal and response to ${medicine.name}.`,
    ],
    ['Genetic evidence', genes.length ? `Check ${genes.join(', ')} against the source reports.` : 'Verify whether a relevant result is available.'],
    ['Medication history', `Reconcile the current list (${profile.medications.length}) with the patient. Check allergies and interactions.`],
    ['Dose and monitoring', 'Review the product label, relevant organ function and monitoring plan.'],
  ] as const;
  const checklistId = useId();
  const [checked, setChecked] = useState<string[]>([]);
  return (
    <fieldset aria-labelledby={`${checklistId}-heading`} className="min-w-0 rounded-xl border border-divider bg-panel px-3 pb-3 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-1 pt-3">
        <h4 id={`${checklistId}-heading`} className="font-semibold">
          Prescribing checklist
        </h4>
        <span role="status" className="flex items-center gap-2 text-sm font-medium tabular-nums">
          <progress className="review-progress h-1.5 w-20" value={checked.length} max={items.length} aria-label="Advisory items reviewed" />
          {checked.length} of {items.length} reviewed
        </span>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Advisory only. Checks clear when you change options or leave this review.</p>
      {(missing.length > 0 || (peer && !peer.check)) && (
        <div className="mt-2 flex gap-2 rounded-lg bg-warning-surface p-3 text-sm font-medium text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            {missing.length > 0 && <p>Missing or unresolved gene findings: {missing.join(', ')}</p>}
            {peer && !peer.check && <p>PGx guidance for {peer.displayName} is unknown.</p>}
          </div>
        </div>
      )}
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {items.map(([label, detail], index) => (
          <label
            htmlFor={`${checklistId}-${index}`}
            key={label}
            className="review-choice flex min-h-control cursor-pointer items-start gap-3 rounded-lg border border-divider p-3 text-sm hover:bg-surface has-checked:border-primary has-checked:bg-muted"
          >
            <Checkbox
              id={`${checklistId}-${index}`}
              className="mt-1"
              checked={checked.includes(label)}
              onChange={() => setChecked((prev) => (prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]))}
            />
            <span>
              <strong className="block font-semibold">{label}</strong>
              <span className="text-muted-foreground">{detail}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
