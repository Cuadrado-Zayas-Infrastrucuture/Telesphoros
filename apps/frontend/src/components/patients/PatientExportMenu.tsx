import { ChevronDown } from 'lucide-react';
import { type Ref, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { PGX_EXPORT_WORDS } from '@/lib/pgxExportWords';
import { HANDOVER_WORDS, PATIENT_PAGE_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';

export type PatientExport = 'consult' | 'handover';

/** The one "Export" button (specs/066 5.1). It opens the choices; the chosen summary opens on the page, and nothing is copied or sent by choosing. */
export function PatientExportMenu({
  buttonRef,
  canHandover = true,
  onChoose,
}: {
  buttonRef: Ref<HTMLButtonElement>;
  canHandover?: boolean;
  onChoose: (choice: PatientExport) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const words = useWords(PATIENT_PAGE_WORDS);
  const handover = useWords(HANDOVER_WORDS);
  const root = useRef<HTMLDivElement>(null);
  // Closes on Escape, returning focus to its button, and when the person points at or moves to anything else.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    };
    const onLeave = (event: Event) => {
      if (!(event.target instanceof Node && root.current?.contains(event.target))) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onLeave);
    document.addEventListener('focusin', onLeave);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onLeave);
      document.removeEventListener('focusin', onLeave);
    };
  }, [open]);
  const choices: ReadonlyArray<{ key: PatientExport; label: string }> = [
    { key: 'consult', label: PGX_EXPORT_WORDS.openButton },
    ...(canHandover ? [{ key: 'handover' as const, label: handover.openButton }] : []),
  ];
  return (
    <div ref={root} className="relative ml-auto">
      <Button ref={buttonRef} type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={`${id}-choices`} onClick={() => setOpen((value) => !value)}>
        {words.exportMenu}
        <ChevronDown aria-hidden="true" className="size-4" />
      </Button>
      <ul id={`${id}-choices`} hidden={!open} className="absolute right-0 z-20 mt-1 w-72 rounded-lg border border-border bg-panel p-1 shadow-panel">
        {choices.map((choice) => (
          <li key={choice.key}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto w-full justify-start py-2 text-left whitespace-normal"
              onClick={() => {
                setOpen(false);
                onChoose(choice.key);
              }}
            >
              {choice.label}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
