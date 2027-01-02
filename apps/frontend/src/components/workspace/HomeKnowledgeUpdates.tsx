import { useEffect, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { HomeFailure } from '@/components/workspace/HomeFailure';
import { HomeRow } from '@/components/workspace/HomeRow';
import { BookOpen } from 'lucide-react';
import { HomeLoading } from './HomeLoading';
import { HomeSection } from '@/components/workspace/HomeSection';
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

  const rows = updates?.state === 'listed' ? updates.rows : [];

  return (
    <HomeSection icon={BookOpen} name={KNOWLEDGE_DIFF_WORDS.worklistHeading} quiet={rows.length === 0}>
      {current?.failed ? (
        <HomeFailure retry={KNOWLEDGE_DIFF_WORDS.worklistRetry} onRetry={() => setAttempt((value) => value + 1)}>
          {KNOWLEDGE_DIFF_WORDS.worklistFailed}
        </HomeFailure>
      ) : !updates ? (
        <HomeLoading label={KNOWLEDGE_DIFF_WORDS.worklistLoading} />
      ) : updates.state === 'off' ? (
        <p className="text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.worklistOff}</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">{KNOWLEDGE_DIFF_WORDS.worklistEmpty}</p>
      ) : (
        <>
          <ul className="patient-reveal divide-y divide-divider">
            {rows.map((row) => (
              <HomeRow
                key={row.evaluationId}
                to={`/patients/${row.patientId}#patient-results`}
                who={row.label ?? row.patientId}
                isIdentifier={!row.label}
                what={<KnowledgeUpdateHeadline evaluationId={row.evaluationId} />}
              />
            ))}
          </ul>
          {updates.total > rows.length && <p className="text-muted-foreground">{updates.total} evaluations with updated guidelines in all. Each patient’s page lists their own.</p>}
        </>
      )}
    </HomeSection>
  );
}
