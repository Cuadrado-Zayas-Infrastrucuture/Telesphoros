import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { MedicineDetail } from '@/components/patients/MedicineDetail';
import { MedicineList } from '@/components/patients/MedicineList';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { LIST_WORDS } from '@/lib/genomicProfileWords';
import { groupMedicines, medicinesOf } from '@/lib/medicineList';

/**
 * The medicine list and the one open medicine (specs/066 5.2, 5.3). The first medicine of the first group is open to begin with. From 1024 px they
 * are side by side; below that they are two views, the list first, and focus follows: to the medicine's heading, and back to its row. Which one is
 * open is kept here and never in the address (CW-13). `children` ends the list.
 */
export function MedicineBrowser({
  profile,
  decided,
  onSimulateStop,
  children,
}: {
  profile: GenomicProfileDto;
  decided: ReadonlySet<string>;
  onSimulateStop: (rxcui: string) => void;
  children?: ReactNode;
}) {
  const medicines = medicinesOf(profile.medications);
  const groups = groupMedicines(medicines);
  const [chosen, setChosen] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const wide = useMediaQuery('(min-width: 1024px)', true);
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const moveFocus = useRef<'medicine' | 'row' | null>(null);
  const found = medicines.find((medicine) => medicine.key === chosen);
  const open = found ?? groups[0]?.medicines[0];
  // A chosen medicine that has left the list returns a small screen to the list, never to another medicine in its place.
  const showMedicine = reading && found !== undefined;
  useEffect(() => {
    const target = moveFocus.current;
    moveFocus.current = null;
    if (target === 'medicine') heading.current?.focus();
    if (target === 'row') rows.current?.querySelector<HTMLElement>('button[aria-current]')?.focus();
  }, [showMedicine, chosen]);
  return (
    <div className={open ? 'grid items-start gap-6 lg:grid-cols-5' : undefined}>
      <div ref={rows} role="region" aria-label={LIST_WORDS.regionLabel} className={`min-w-0 flex-col gap-5 lg:col-span-2 ${showMedicine ? 'hidden lg:flex' : 'flex'}`}>
        <MedicineList
          groups={groups}
          openKey={open?.key ?? null}
          decided={decided}
          onOpen={(key) => {
            if (!wide) moveFocus.current = 'medicine';
            setChosen(key);
            setReading(true);
          }}
        />
        {children}
      </div>
      {open && (
        <div className={`min-w-0 lg:col-span-3 ${showMedicine ? '' : 'hidden lg:block'}`}>
          <MedicineDetail
            key={open.key}
            medicine={open}
            genes={profile.genes}
            headingRef={heading}
            onSimulateStop={onSimulateStop}
            onBack={() => {
              moveFocus.current = 'row';
              setReading(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
