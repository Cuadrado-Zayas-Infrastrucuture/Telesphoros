import { useRef } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

/** Both entry points keep their own search scope, timing and submit behavior. */
export function PatientCodeSearch({
  id,
  value,
  describedBy,
  invalid,
  onChange,
}: {
  id: string;
  value: string;
  describedBy: string;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className="relative min-w-0 flex-1">
      <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-muted-foreground" />
      <Input
        id={id}
        ref={field}
        className={value ? 'bg-panel pr-12 pl-10' : 'bg-panel pr-2 pl-10'}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        placeholder="Patient code"
      />
      {value && (
        <Button
          variant="ghost"
          size="sm"
          className="absolute top-0 right-0 px-2"
          aria-label="Clear patient search"
          onClick={() => {
            onChange('');
            field.current?.focus();
          }}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
