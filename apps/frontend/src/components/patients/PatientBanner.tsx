import type { PatientDemographicsDto } from '@telesphoros/shared-types';
import { onDate } from '@/lib/formatWhen';
import { exactAge } from '@/lib/patientSummary';
import { PATIENT_BANNER_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';

/**
 * Who this record is about, at the top of the page: name, date of birth, exact age and sex, so a clinician can
 * confirm the patient without reading down to the demographics table. It shows values this page has already read
 * for this one patient; like the table, they live only in page state (never in the title, the address or a log).
 */
export function PatientBanner({ label, value }: { label: string; value?: PatientDemographicsDto }) {
  const words = useWords(PATIENT_BANNER_WORDS);
  const name = [value?.givenName, value?.familyName].filter(Boolean).join(' ');
  const age = value ? exactAge(value.dateOfBirth) : null;
  const facts = [
    { label: words.dateOfBirth, value: value?.dateOfBirth ? onDate(value.dateOfBirth) : null },
    { label: words.age, value: age === null ? null : words.years(String(age)) },
    { label: words.sex, value: value?.sex === 'male' ? words.sexMale : value?.sex === 'female' ? words.sexFemale : null },
  ].filter((fact) => fact.value);
  const identified = Boolean(name || facts.length);
  return (
    <div role={identified ? 'group' : undefined} aria-label={identified ? words.groupLabel : undefined} className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 wrap-anywhere">
        {name && <p className="text-xl font-semibold">{name}</p>}
        <h1 className={name ? 'rounded-md border border-divider bg-surface px-2 py-1 text-sm! font-medium tracking-normal! text-muted-foreground' : 'text-xl! font-semibold'}>
          {label}
        </h1>
      </div>
      {facts.length > 0 && (
        <dl className="flex flex-wrap gap-x-5 gap-y-1 sm:border-l sm:border-divider sm:pl-5">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-sm text-muted-foreground">{fact.label}</dt>
              <dd className="font-semibold tabular-nums">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
