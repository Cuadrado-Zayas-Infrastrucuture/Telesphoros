import { Check } from 'lucide-react';

export function ReviewSteps({ label, steps, step }: { label: string; steps: readonly string[]; step: number }) {
  return (
    <ol aria-label={label} className="flex flex-wrap items-center gap-y-2 border-b border-divider pb-3 text-xs sm:text-sm">
      {steps.map((label, index) => (
        <li
          key={label}
          aria-current={index === step ? 'step' : undefined}
          className={`flex items-center gap-1 grow last:grow-0 sm:gap-2 ${index === step ? 'font-semibold text-primary' : 'font-medium text-muted-foreground'}`}
        >
          <span
            className={`flex size-5 items-center justify-center rounded-full sm:size-6 ${index === step ? 'bg-primary text-primary-foreground' : index < step ? 'bg-muted text-primary' : 'border border-divider bg-surface'}`}
          >
            {index < step ? (
              <>
                <Check className="size-4" aria-hidden="true" />
                <span className="sr-only">Completed</span>
              </>
            ) : (
              index + 1
            )}
          </span>
          {label}
          {index < steps.length - 1 && <span aria-hidden="true" className={`mx-1 h-px flex-1 sm:mx-2 ${index < step ? 'bg-primary' : 'bg-divider'}`} />}
        </li>
      ))}
    </ol>
  );
}
