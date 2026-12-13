import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { SubmitError, type ApiFetch } from '@/lib/api';
import { currentDecisionEntry, readDecisionHistory, readDecisionNote, readPatientResults, type DecisionNoteLoad } from '@/lib/clinicianDecisions';
import { formatHandoverSummary, type HandoverDecision, type HandoverWords } from '@/lib/handoverText';
import { usePatientLabel } from '@/lib/patientLabel';
import { readFollowups } from '@/lib/patientFollowups';
import { evaluationStanding } from '@/lib/resultStatus';
import { syntheticStagingMode } from '@/lib/storageMode';
import { HANDOVER_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';

const COPY_FEEDBACK_MS = 1800;

/**
 * The reads the handover is assembled from, made when the panel opens: the results list's first page, the follow-ups
 * list's first page, and per current result its decision history and current note — the same bounded fan-out as the
 * timeline, no new endpoint. A failed history or note read is named in that result's lines; a failed list read fails
 * the panel, with a retry, rather than copying a summary that silently misses a section. In synthetic staging
 * decisions are not switched on, so no history is read and every decision section reads "No decision recorded".
 */
async function loadHandover(apiFetch: ApiFetch, patientId: string, label: string, words: HandoverWords, signal: AbortSignal): Promise<string> {
  const [results, followups] = await Promise.all([readPatientResults(apiFetch, patientId, 1, signal), readFollowups(apiFetch, patientId, 1, undefined, signal)]);
  const current = results.data
    .filter((evaluation) => !evaluationStanding(evaluation).fold)
    .flatMap((evaluation) => evaluation.results.map((result) => ({ evaluation, result })));
  const decisions = new Map<string, HandoverDecision>();
  if (syntheticStagingMode()) {
    for (const { result } of current) decisions.set(result.id, { kind: 'off' });
  } else {
    await Promise.all(
      current.map(async ({ evaluation, result }) => {
        try {
          const history = await readDecisionHistory(apiFetch, result.id, evaluation.id, patientId, signal);
          const noteRef = currentDecisionEntry(history)?.note ?? null;
          let note: DecisionNoteLoad = { status: 'none' };
          if (noteRef) {
            try {
              const loaded = await readDecisionNote(apiFetch, noteRef, signal);
              note = { status: 'ready', body: loaded.body, redacted: loaded.redacted };
            } catch (caught) {
              if (signal.aborted || caught instanceof SessionEndedError) throw caught;
              note = { status: 'failed' };
            }
          }
          decisions.set(result.id, { kind: 'loaded', history, note });
        } catch (caught) {
          if (signal.aborted || caught instanceof SessionEndedError) throw caught;
          decisions.set(result.id, { kind: 'failed' });
        }
      }),
    );
  }
  return formatHandoverSummary({
    label,
    generatedAt: new Date(),
    actor: followups.currentActor,
    evaluations: results.data,
    decisions,
    moreResults: results.meta.totalPages > 1,
    followups: followups.items,
    moreFollowups: followups.hasMore,
    words,
  });
}

/**
 * Workflow #13 (full panel): a collapsible "Patient summary for handover" beside the SBAR export on the genomic
 * profile, following `GenomicConsultExportPanel` exactly — deterministic plain text in a `<pre>` region, one-click
 * copy with copied/failed feedback and an `sr-only` announcement. Exporting copies text; it writes nothing.
 */
export function HandoverExportPanel({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const id = useId();
  const { apiFetch } = useAuth();
  const words = useWords(HANDOVER_WORDS);
  const label = usePatientLabel() ?? words.heading;
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadHandover(apiFetch, patientId, label, words, controller.signal).then(
      (loaded) => {
        if (!controller.signal.aborted) setText(loaded);
      },
      (caught: unknown) => {
        if (controller.signal.aborted || caught instanceof SessionEndedError) return;
        setError(caught instanceof SubmitError ? caught.message : words.failed);
      },
    );
    return () => controller.abort();
  }, [apiFetch, patientId, label, words, attempt]);

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  };

  return (
    <div aria-labelledby={`${id}-heading`} className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 id={`${id}-heading`} className="text-base font-semibold text-foreground">
            {words.heading}
          </h3>
          <p className="text-xs text-muted-foreground">{words.intro}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={!text} onClick={() => void handleCopy()}>
            {copyState === 'copied' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copyState === 'copied' ? words.copied : copyState === 'failed' ? words.copyFailed : words.copyButton}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            {words.closeButton}
          </Button>
        </div>
      </div>
      <span role="status" className="sr-only">
        {copyState === 'copied' ? words.copiedAnnouncement : copyState === 'failed' ? words.copyFailedAnnouncement : ''}
      </span>
      {error ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-destructive">
            {error}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setError(null);
              setText(null);
              setAttempt((n) => n + 1);
            }}
          >
            {words.retry}
          </Button>
        </div>
      ) : text === null ? (
        <ContentSkeleton label={words.loading} variant="detail" />
      ) : (
        <pre
          tabIndex={0}
          role="region"
          aria-labelledby={`${id}-heading`}
          className="max-h-96 overflow-auto whitespace-pre-wrap rounded border border-divider bg-surface p-3 font-mono text-xs text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {text}
        </pre>
      )}
    </div>
  );
}
