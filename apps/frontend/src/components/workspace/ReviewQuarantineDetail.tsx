import { useEffect, useState } from 'react';
import type { EvaluationDto, QuarantineEntryDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { SubmitError } from '@/lib/api';
import { lastCorrectionId, readEvaluation, retractEvaluation } from '@/lib/reviewQueue';
import { REVIEW_WORDS } from '@/lib/words/review';
import { useWords } from '@/lib/words/screens';

/**
 * One quarantined row opened in place (workflow item #4, D-4): a reviewer retracts each still-active evaluation as wrong-patient. The retraction
 * names the last correction the reviewer saw — read from the evaluation itself (`GET /evaluations/:id`, whose `corrections` are oldest first) —
 * and the server refuses a stale chain, so a changed evaluation is reloaded before deciding again. In staging this section is off (the pipeline
 * is off), so the control is unreachable there; it is built correctly anyway.
 */
export function ReviewQuarantineDetail({ row }: { row: QuarantineEntryDto }) {
  const { apiFetch } = useAuth();
  const words = useWords(REVIEW_WORDS);
  const [selected, setSelected] = useState<string | null>(null);
  const [result, setResult] = useState<{ key: string; evaluation: EvaluationDto | null; failed: boolean } | null>(null);
  const [retractBusy, setRetractBusy] = useState(false);
  const [retracted, setRetracted] = useState<string | null>(null);
  const [retractError, setRetractError] = useState('');
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    readEvaluation(apiFetch, selected, controller.signal).then(
      (evaluation) => {
        if (!controller.signal.aborted) setResult({ key: selected, evaluation, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ key: selected, evaluation: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, selected]);
  const current = selected !== null && result?.key === selected ? result : null;
  const evaluation = current?.evaluation ?? null;
  const evalFailed = current?.failed ?? false;
  const rejectLabels: Record<string, string> = {
    'different-person': words.basisDifferentPerson,
    'identifier-conflict': words.basisIdentifierConflict,
    'cannot-establish': words.basisCannotEstablish,
  };
  async function retract() {
    if (!evaluation || retractBusy) return;
    setRetractBusy(true);
    setRetractError('');
    try {
      await retractEvaluation(apiFetch, evaluation.id, lastCorrectionId(evaluation));
      setRetracted(evaluation.id);
    } catch (error) {
      setRetractError(error instanceof SubmitError && error.status === 409 ? words.retractChanged : words.retractFailedSave);
    } finally {
      setRetractBusy(false);
    }
  }
  return (
    <div className="w-full space-y-3 border-t border-divider pt-3 text-sm">
      <p>{words.retractIntro}</p>
      <p>
        {row.basisCode ? words.rejectedBasis(rejectLabels[row.basisCode] ?? row.basisCode) : words.linkRejected} · {words.rejectedAt(new Date(row.rejectedAt).toLocaleDateString())}
      </p>
      <p>{words.activeEvaluations(String(row.activeEvaluationIds.length))}</p>
      <ul className="divide-y divide-divider">
        {row.activeEvaluationIds.map((evaluationId) => {
          const isSelected = selected === evaluationId;
          return (
            <li key={evaluationId} className="space-y-2 break-words py-2">
              <p className="font-mono text-xs">{evaluationId}</p>
              {retracted === evaluationId && <p role="status">{words.retracted}</p>}
              <Button variant="outline" size="sm" aria-expanded={isSelected} onClick={() => setSelected(isSelected ? null : evaluationId)}>
                {words.retractEvaluation}
              </Button>
              {isSelected && (
                <div className="space-y-2">
                  {evalFailed ? (
                    <p role="alert">{words.retractFailed}</p>
                  ) : !evaluation ? (
                    <ContentSkeleton label={words.retractLoading} variant="list" />
                  ) : (
                    <>
                      <p>{evaluation.corrections.length === 0 ? words.noCorrections : words.correctionsCount(String(evaluation.corrections.length))}</p>
                      {evaluation.state !== 'active' && <p>{words.retractNotPossible}</p>}
                      {retractError && <p role="alert">{retractError}</p>}
                      <Button
                        className="h-auto min-h-control whitespace-normal"
                        disabled={retractBusy || evaluation.state !== 'active' || retracted === evaluationId}
                        onClick={() => void retract()}
                      >
                        {retractBusy ? words.retracting : words.retractConfirm}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {/* Closing is the row's own toggle above: it re-reads the section, so the retracted row has left by the time the list shows again. */}
    </div>
  );
}
