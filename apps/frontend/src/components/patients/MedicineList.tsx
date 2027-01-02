import { useId, useState } from 'react';
import { MedicineListRow } from '@/components/patients/MedicineListRow';
import type { MedicineDecisions } from '@/hooks/useRecordedDecisions';
import { Button } from '@/components/ui/Button';
import { LIST_WORDS, NOT_SAFE_SENTENCE } from '@/lib/genomicProfileWords';
import { groupHeading, medicineFilters, medicineLines, type groupMedicines } from '@/lib/medicineList';
import { isNoGuidanceOutcome, NO_GUIDANCE_MARKER } from '@/lib/resultStatus';

/** How many medicines without a guideline are listed before the rest wait behind "Show more". */
const FIRST_SHOWN = 5;

/**
 * Every current medication, grouped by outcome (specs/066 5.2). A long group of medicines without a guideline shows its first few, but its count,
 * "This does not mean it is safe." and any medicine with something to say are always in view (CW-2, CW-4).
 */
export function MedicineList({
  groups,
  openKey,
  decisions,
  onOpen,
}: {
  groups: ReturnType<typeof groupMedicines>;
  openKey: string | null;
  decisions: MedicineDecisions;
  onOpen: (key: string) => void;
}) {
  const id = useId();
  const [all, setAll] = useState(false);
  return groups.map(({ outcome, medicines }) => {
    const rows = medicines.map((medicine) => ({ ...medicine, lines: medicineLines(medicine.check, decisions.decided) }));
    const kept = rows.filter((row, index) => outcome !== 'no-guideline' || index < FIRST_SHOWN || row.lines.length > 0 || row.key === openKey);
    const waiting = rows.length - kept.length;
    return (
      <div key={outcome} className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h4 id={`${id}-${outcome}`} className={`text-sm font-semibold ${outcome === 'held' ? 'text-warning' : outcome === 'shown' ? 'text-primary' : ''}`}>
            {groupHeading(outcome, medicines.length)}
          </h4>
          {outcome !== 'no-guideline' && (
            <span className="rounded-md border border-divider bg-panel px-2 text-sm font-medium text-muted-foreground tabular-nums">{medicines.length}</span>
          )}
        </div>
        {outcome === 'no-guideline' && <p className="text-sm text-muted-foreground">{NOT_SAFE_SENTENCE}</p>}
        {isNoGuidanceOutcome(outcome) && <p className="text-sm text-muted-foreground">{NO_GUIDANCE_MARKER}</p>}
        <ul aria-labelledby={`${id}-${outcome}`} className="divide-y divide-divider rounded-xl border border-divider bg-panel">
          {(all ? rows : kept).map((row) => (
            <li key={row.key}>
              <MedicineListRow pending={medicineFilters(row, decisions).pending} name={row.name} lines={row.lines} open={row.key === openKey} onOpen={() => onOpen(row.key)} />
            </li>
          ))}
        </ul>
        {waiting > 0 && (
          <Button type="button" variant="ghost" size="sm" className="self-start" aria-expanded={all} onClick={() => setAll((value) => !value)}>
            {all ? LIST_WORDS.showFewer : LIST_WORDS.showMore(waiting)}
          </Button>
        )}
      </div>
    );
  });
}
