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
    <fieldset className="min-w-0 rounded-lg border border-divider bg-panel px-4 pb-3">
      <legend className="px-1 font-semibold">Prescribing checklist</legend>
      <div className="flex flex-wrap justify-between gap-1 py-1 text-sm text-muted-foreground">
        <span>Advisory only. Checks clear when you change options or leave this review.</span>
        <span role="status" className="font-medium text-foreground">
          {checked.length} of {items.length} reviewed
        </span>
      </div>
      {missing.length > 0 && <p className="text-sm font-medium text-warning">Missing or unresolved gene findings: {missing.join(', ')}</p>}
      {peer && !peer.check && <p className="text-sm font-medium text-warning">PGx guidance for {peer.displayName} is unknown.</p>}
      <div className="grid gap-x-6 md:grid-cols-2">
        {items.map(([label, detail], index) => (
          <label htmlFor={`${checklistId}-${index}`} key={label} className="flex min-h-control cursor-pointer items-start gap-3 border-t border-divider py-2 text-sm">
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
