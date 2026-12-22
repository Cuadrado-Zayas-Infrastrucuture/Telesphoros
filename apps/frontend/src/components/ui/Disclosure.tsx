import { ChevronDown } from 'lucide-react';
import { type ReactNode, type Ref, useId, useState } from 'react';
import { Button } from '@/components/ui/Button';

/**
 * A less-used part of a page, one press away. Its content is made when it is first opened and then only hidden, so closing it never loses what was
 * typed there. Never for a safety statement: those stay in view.
 */
export function Disclosure({
  label,
  open,
  onToggle,
  buttonRef,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  const id = useId();
  const [made, setMade] = useState(open);
  if (open && !made) setMade(true);
  return (
    <div className="flex flex-col gap-4 border-t border-border pt-3">
      <Button ref={buttonRef} type="button" variant="ghost" className="justify-between px-0" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        {label}
        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${open ? 'rotate-180' : ''}`} />
      </Button>
      <div id={id} hidden={!open}>
        {made && children}
      </div>
    </div>
  );
}
