import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { usePatientEvaluations } from '@/hooks/usePatientEvaluations';
import { when } from '@/lib/formatWhen';
import { LIST_WORDS } from '@/lib/genomicProfileWords';
import { otherResults } from '@/lib/otherResults';
import { IDENTITY_TABLE, useRecordingHeld } from '@/lib/patientIdentity';
import { outcomeLabel } from '@/lib/resultStatus';
import { useWords } from '@/lib/words/screens';

/** How many drugs are listed before the rest wait behind "Show more". Holds are never among those that wait. */
const FIRST_SHOWN = 10;
const link = 'inline-flex min-h-control items-center font-medium text-primary underline-offset-2 hover:underline wrap-anywhere';

/**
 * The end of the medicine list (founder, 2026-12-22): current results for drugs that are on no row above, and reports held as a whole, each linking
 * to its stored result. A read that fails says so, and never looks like there is nothing more. While the patient's identity is unknown these wait
 * with the results they lead to.
 */
export function OtherResults({ patientId, profile, visible }: { patientId: string; profile: GenomicProfileDto; visible: boolean }) {
  const id = useId();
  const held = useRecordingHeld();
  const identityWords = useWords(IDENTITY_TABLE);
  const read = usePatientEvaluations(patientId, visible && !held);
  const [all, setAll] = useState(false);
  if (held) return <p className="text-sm text-muted-foreground">{identityWords.held}</p>;
  if (read === null)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {LIST_WORDS.othersLoading}
      </p>
    );
  if (read.kind === 'off') return null;
  if (read.kind === 'failed')
    return (
      <p role="alert" className="text-sm text-destructive">
        {LIST_WORDS.othersFailed}
      </p>
    );
  const { results, heldReports } = otherResults(read.evaluations, profile);
  if (results.length + heldReports.length === 0) return null;
  const kept = results.filter((row, index) => index < FIRST_SHOWN || row.outcome === 'held' || row.knowledgeChanged);
  const waiting = results.length - kept.length;
  return (
    <div className="flex flex-col gap-1">
      <h4 id={`${id}-heading`} className="text-sm font-semibold">
        {LIST_WORDS.othersHeading}
      </h4>
      <p className="text-sm text-muted-foreground">{LIST_WORDS.othersIntro}</p>
      <ul aria-labelledby={`${id}-heading`} className="divide-y divide-border border-y border-border">
        {heldReports.map((report) => (
          <li key={report.evaluationId} className="flex flex-col px-3 py-1">
            <Link to="#patient-results" className={link}>
              {LIST_WORDS.heldReport(when(report.createdAt))}
            </Link>
            <span className="text-sm text-warning">{outcomeLabel('held')}</span>
            {report.message && <span className="text-sm text-muted-foreground">{report.message}</span>}
          </li>
        ))}
        {(all ? results : kept).map((row) => (
          <li key={row.key} className="flex flex-col px-3 py-1">
            <Link to={{ search: `?result=${encodeURIComponent(row.resultId)}` }} className={link}>
              {row.name}
            </Link>
            <span className={`text-sm ${row.outcome === 'held' ? 'text-warning' : 'text-muted-foreground'}`}>
              {outcomeLabel(row.outcome)}
              {row.count > 1 && `, ${LIST_WORDS.othersCount(row.count)}`}
            </span>
            {row.knowledgeChanged && <span className="text-sm text-muted-foreground">{LIST_WORDS.changed}.</span>}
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
}
