import { useEffect, useState } from 'react';
import { drugPresentation, type KnowledgeDiffDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { KNOWLEDGE_DIFF_CHANGE_LABELS, KNOWLEDGE_DIFF_WORDS } from '@/lib/knowledgeDiffWords';
import { getEvaluationKnowledgeDiff } from '@/lib/knowledgeUpdates';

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
export function KnowledgeUpdateHeadline({ evaluationId }: { evaluationId: string }) {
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
