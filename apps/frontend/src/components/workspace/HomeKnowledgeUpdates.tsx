import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { drugPresentation, type KnowledgeDiffDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { KNOWLEDGE_DIFF_CHANGE_LABELS, KNOWLEDGE_DIFF_WORDS } from '@/lib/knowledgeDiffWords';
import { getEvaluationKnowledgeDiff, readKnowledgeUpdates, type KnowledgeUpdates } from '@/lib/knowledgeUpdates';

/** The diff's own headline, in the panel's fixed words: one line per drug whose outcome or wording changed, or the no-change sentence. */
function headlineOf(diff: KnowledgeDiffDto): string {
  if (!diff.materiallyChanged) return KNOWLEDGE_DIFF_WORDS.noMaterialChange;
  const changed = diff.drugDiffs.filter((entry) => entry.change !== 'unchanged');
  if (changed.length === 0) return KNOWLEDGE_DIFF_WORDS.noMaterialChange;
  return changed.map((entry) => `${drugPresentation({ name: entry.drug }).displayName}: ${KNOWLEDGE_DIFF_CHANGE_LABELS[entry.change]}`).join(' · ');
}

/**
 * One worklist row's headline: the diff's own, once it answers. While it loads, or when it cannot be read, the row keeps the generic
 * line it always had — a missing headline never hides the row.
 */
function KnowledgeUpdateHeadline({ evaluationId }: { evaluationId: string }) {
  const { apiFetch } = useAuth();
  const [headline, setHeadline] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getEvaluationKnowledgeDiff(apiFetch, evaluationId, controller.signal).then(
      (diff) => {
        if (!controller.signal.aborted) setHeadline(headlineOf(diff));
      },
      () => {
        // The generic line stays; the row is still listed.
      },
    );
    return () => controller.abort();
  }, [apiFetch, evaluationId]);
  return <p className="text-muted-foreground">{headline ?? KNOWLEDGE_DIFF_WORDS.worklistRowDetail}</p>;
}

/**
 * Spec 061 Slice 2: worklist section below Held results showing current evaluations made under earlier guidelines
 * (`GET /api/v1/evaluations?current=true&knowledgeStatus=changed`). Mirrors `HomeHeldResults` (WL-1 to WL-9).
 */
export function HomeKnowledgeUpdates() {
  const { apiFetch } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; updates: KnowledgeUpdates | null; failed: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readKnowledgeUpdates(apiFetch, controller.signal).then(
      (updates) => {
        if (!controller.signal.aborted) setResult({ attempt, updates, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ attempt, updates: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, attempt]);

  const current = result?.attempt === attempt ? result : null;
  const updates = current?.updates;

  return (
    <section aria-label={KNOWLEDGE_DIFF_WORDS.worklistHeading} className="flex w-full flex-col gap-2 text-sm">
      <h2 className="font-medium">{KNOWLEDGE_DIFF_WORDS.worklistHeading}</h2>
      {current?.failed ? (
        <>
          <p>{KNOWLEDGE_DIFF_WORDS.worklistFailed}</p>
          <Button variant="outline" size="sm" className="self-start" onClick={() => setAttempt((value) => value + 1)}>
            {KNOWLEDGE_DIFF_WORDS.worklistRetry}
          </Button>
        </>
      ) : !updates ? (
        <p className="text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.worklistLoading}</p>
      ) : updates.state === 'off' ? (
        <p className="text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.worklistOff}</p>
      ) : updates.rows.length === 0 ? (
        <p className="text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.worklistEmpty}</p>
      ) : (
        <>
          <ul className="divide-y divide-divider">
            {updates.rows.map((row) => (
              <li key={row.evaluationId} className="flex flex-col py-1">
                <Link
                  className="inline-flex min-h-control items-center font-medium underline-offset-2 wrap-anywhere hover:underline"
                  to={`/patients/${row.patientId}#patient-results`}
                  aria-label={`Open guideline update for ${row.label ?? row.patientId}`}
                >
                  <span className={row.label ? 'slashed-zero' : 'font-mono text-xs'}>{row.label ?? row.patientId}</span>
                </Link>
                <KnowledgeUpdateHeadline evaluationId={row.evaluationId} />
              </li>
            ))}
          </ul>
          {updates.total > updates.rows.length && (
            <p className="text-muted-foreground">{updates.total} evaluations with updated guidelines in all. Each patient’s page lists their own.</p>
          )}
        </>
      )}
    </section>
  );
}
