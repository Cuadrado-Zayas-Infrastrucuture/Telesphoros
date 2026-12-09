import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { KNOWLEDGE_DIFF_WORDS } from '@/lib/knowledgeDiffWords';
import { readKnowledgeUpdates, type KnowledgeUpdates } from '@/lib/knowledgeUpdates';
import { KnowledgeUpdateHeadline } from './KnowledgeUpdateHeadline';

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
