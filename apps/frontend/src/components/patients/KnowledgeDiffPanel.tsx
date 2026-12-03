import { useId, useState } from 'react';
import { drugPresentation, type KnowledgeDiffChange, type KnowledgeDiffDrugSnapshot, type KnowledgeDiffDto } from '@telesphoros/shared-types';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { SubmitError } from '@/lib/api';
import { KNOWLEDGE_DIFF_CHANGE_LABELS, KNOWLEDGE_DIFF_WORDS } from '@/lib/knowledgeDiffWords';
import { getEvaluationKnowledgeDiff } from '@/lib/knowledgeUpdates';
import { outcomeLabel } from '@/lib/resultStatus';

const CHANGE_TONE: Readonly<Record<KnowledgeDiffChange, string>> = {
  'outcome-changed': 'text-warning',
  'wording-changed': 'text-warning',
  added: 'text-primary',
  removed: 'text-muted-foreground',
  unchanged: 'text-muted-foreground',
};

function formatSnapshot(snapshot: KnowledgeDiffDrugSnapshot | null): string {
  if (!snapshot) return KNOWLEDGE_DIFF_WORDS.notInSet;
  const parts: string[] = [outcomeLabel(snapshot.outcome)];
  if (snapshot.strength) parts.push(`Strength: ${snapshot.strength}`);
  if (snapshot.recommendationText) parts.push(snapshot.recommendationText);
  if (snapshot.reasonCode) parts.push(`Reason: ${snapshot.reasonCode}`);
  return parts.join(' · ');
}

/**
 * Spec 061 Slice 2: on-demand read-only "Time-Travel" diff panel calling `GET /api/v1/evaluations/:id/knowledge-diff`.
 * Displays recorded result vs. under-current-guidelines side-by-side without mutating any stored evaluation.
 */
export function KnowledgeDiffPanel({ evaluationId }: { evaluationId: string }) {
  const { apiFetch } = useAuth();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diff, setDiff] = useState<KnowledgeDiffDto | null>(null);

  const handleToggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (diff) return;
    setLoading(true);
    setError(null);
    try {
      const result = await getEvaluationKnowledgeDiff(apiFetch, evaluationId);
      setDiff(result);
    } catch (caught: unknown) {
      if (caught instanceof SessionEndedError) return;
      setError(caught instanceof SubmitError ? caught.message : KNOWLEDGE_DIFF_WORDS.failed);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => void handleToggle()}>
        {open ? KNOWLEDGE_DIFF_WORDS.compareClose : KNOWLEDGE_DIFF_WORDS.compareOpen}
      </Button>

      {open && (
        <section id={`${id}-panel`} aria-label={KNOWLEDGE_DIFF_WORDS.regionLabel} className="flex w-full flex-col gap-3 rounded-lg border border-border bg-surface p-3.5 text-sm">
          {loading ? (
            <p className="text-xs text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.loading}</p>
          ) : error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : !diff ? null : diff.status === 'unavailable' ? (
            <p className="text-xs text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.unavailable}</p>
          ) : (
            <>
              <p className="rounded-md bg-warning-surface px-3 py-2 text-xs font-medium text-foreground">{KNOWLEDGE_DIFF_WORDS.previewBanner}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
                <span>
                  {KNOWLEDGE_DIFF_WORDS.evaluatedWithLabel} {diff.evaluatedWith.slice(0, 12)}…
                </span>
                {diff.loadedNow && (
                  <span>
                    {KNOWLEDGE_DIFF_WORDS.loadedNowLabel} {diff.loadedNow.slice(0, 12)}…
                  </span>
                )}
              </div>

              {!diff.materiallyChanged && <p className="text-xs text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.noMaterialChange}</p>}

              {diff.drugDiffs.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {diff.drugDiffs.map((entry, index) => {
                    const presented = drugPresentation({ name: entry.drug });
                    return (
                      <li key={`${index}-${presented.ariaLabel}`} className="flex flex-col gap-1.5 rounded border border-divider bg-panel p-2.5 text-xs">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span aria-label={presented.ariaLabel} className="font-semibold text-foreground">
                            {presented.displayName}
                          </span>
                          <span className={`font-medium ${CHANGE_TONE[entry.change]}`}>{KNOWLEDGE_DIFF_CHANGE_LABELS[entry.change]}</span>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="flex flex-col gap-0.5 rounded border border-divider bg-surface p-2">
                            <span className="font-medium text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.beforeLabel}</span>
                            <span className="text-foreground">{formatSnapshot(entry.before)}</span>
                          </div>
                          <div className="flex flex-col gap-0.5 rounded border border-divider bg-surface p-2">
                            <span className="font-medium text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.afterLabel}</span>
                            <span className="text-foreground">{formatSnapshot(entry.after)}</span>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
