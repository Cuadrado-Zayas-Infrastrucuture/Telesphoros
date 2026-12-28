import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { useEffect, useRef, useState } from 'react';
import type { ClinicianDecisionCreate, ClinicianDecisionHistoryDto, EvaluationSummaryDto } from '@telesphoros/shared-types';
import { CDR_CODE_LABELS, drugPresentation } from '@telesphoros/shared-types';
import { Check, Copy } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { basisIsActive, currentDecisionEntry, decisionLabels, decisionStanding, EVIDENCE_DISPUTED, readDecisionHistory, type DecisionLink } from '@/lib/clinicianDecisions';
import { readFollowupAssignees } from '@/lib/patientFollowups';
import { useFollowupRecording } from '@/hooks/useFollowupRecording';
import { DecisionForm } from './DecisionForm';
import { DecisionNote, useDecisionNote } from './DecisionNote';
import { clinicianLabel } from '@/lib/clinicianLabel';
import { formatDecisionRecord, formatStoredResultBasis } from '@/lib/pgxBasisText';
import { RESULTS_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';

const COPY_FEEDBACK_MS = 1800;

export function DecisionPanel({
  evaluation,
  result,
  followupBusy,
  onFollowup,
  onStale,
}: {
  evaluation: EvaluationSummaryDto;
  result: EvaluationSummaryDto['results'][number];
  followupBusy: boolean;
  /** Null where no follow-up can be linked: the decision is kept under another record of this patient, and the API links one only within a record. */
  onFollowup: ((link: DecisionLink) => void) | null;
  /** A write was refused because the result changed (409): the list re-reads, so `evaluation.current` here is fresh again. */
  onStale: () => void;
}) {
  const { apiFetch, roles } = useAuth();
  const words = useWords(RESULTS_WORDS);
  const [read, setRead] = useState<{ history: ClinicianDecisionHistoryDto; actor: string } | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<ClinicianDecisionCreate['entryKind'] | null>(null);
  const [saved, setSaved] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const recording = useFollowupRecording();
  // The second step a clinician asked for while saving a decision (specs/038 D14). It waits for the history read that follows the save,
  // because that read carries the id the server gave the decision; the step is never started from what the browser assumes was stored.
  const wanted = useRef<{ due: string | null } | null>(null);
  const [stepMissed, setStepMissed] = useState(false);
  // The guided second step did start for the decision just saved. The panel cannot tell whether the follow-up form that opened was then
  // saved or cancelled; the outcome is reported below the results, where the form closes.
  const [guidedStarted, setGuidedStarted] = useState(false);
  const [noteAttempt, setNoteAttempt] = useState(0);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );
  // The current decision and its note, read once here: the copy record is built from them, and the history list below
  // shows the same note read instead of fetching it again. Null while the history is still loading.
  const current = read ? currentDecisionEntry(read.history) : null;
  const noteLoad = useDecisionNote(current?.note ?? null, noteAttempt);
  const recordText = read ? formatDecisionRecord(evaluation, result, read.history, read.actor, noteLoad) : null;
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([readDecisionHistory(apiFetch, result.id, evaluation.id, evaluation.patientId, controller.signal), readFollowupAssignees(apiFetch, controller.signal)]).then(
      ([history, people]) => {
        if (controller.signal.aborted) return;
        setRead({ history, actor: people.currentActor });
        setError(false);
        const next = wanted.current;
        if (!next || !onFollowup) return;
        wanted.current = null;
        const decided = currentDecisionEntry(history);
        if (history.currentDecisionId && decided?.response) {
          setGuidedStarted(true);
          onFollowup({
            id: history.currentDecisionId,
            label: `${drugPresentation({ name: result.drug }).displayName} · ${decisionLabels[decided.response]}`,
            guided: true,
            due: next.due,
          });
        } else setStepMissed(true);
      },
      () => {
        if (!controller.signal.aborted) setError(true);
      },
    );
    return () => controller.abort();
  }, [apiFetch, result.id, result.drug, evaluation.id, evaluation.patientId, attempt, onFollowup]);
  function reload(wasSaved = false) {
    setRead(null);
    setError(false);
    setEditing(null);
    setSaved(wasSaved);
    setGuidedStarted(false);
    setAttempt((value) => value + 1);
  }
  async function handleCopyRecord() {
    if (!recordText) return;
    try {
      await navigator.clipboard.writeText(recordText);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  }
  if (error)
    return (
      <div>
        <p role="alert">Decision history could not be loaded. No decision is inferred.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => reload()}>
            Retry decision history
          </Button>
          <Button size="sm" variant="outline" disabled>
            Copy decision record
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">Copy decision record is unavailable while the decision history cannot be loaded.</p>
      </div>
    );
  if (!read) return <ContentSkeleton label="Loading decision history…" variant="list" />;
  const { history, actor } = read;
  const head = history.entries.find((entry) => entry.id === history.headEntryId);
  const eligible = decisionStanding(evaluation, result).open && basisIsActive(history);
  const onlyDisputed = history.basis.length === 1 && history.basis[0] === 'disputed';
  const canWrite = roles.includes('clinician') && eligible;
  const author = head?.createdBy === actor && head.entryKind !== 'entered-in-error';
  // One visible checklist for the decision just saved and the follow-up that follows it, so the clinician never has to infer whether the
  // second step happened. It replaces the two separate status lines. The follow-up action lives in the checklist while it is shown, so
  // there is only ever one "Schedule linked follow-up" button on the page; where follow-ups cannot be recorded here there is none.
  const showChecklist = saved || stepMissed;
  const scheduleFollowup =
    onFollowup && canWrite && history.currentDecisionId && current?.response ? (
      <Button
        size="sm"
        variant="outline"
        disabled={followupBusy}
        onClick={() => onFollowup({ id: history.currentDecisionId!, label: `${drugPresentation({ name: result.drug }).displayName} · ${decisionLabels[current.response!]}` })}
      >
        Schedule linked follow-up
      </Button>
    ) : null;
  // Said once: in the checklist while it is shown, and on its own otherwise. Where nothing records follow-ups, that is said instead.
  const notLinkable = !onFollowup && canWrite && recording !== 'paused';
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-3">
      <p className="text-sm text-muted-foreground">A decision records clinical intent. It does not record an order, dispensing or medication use.</p>
      {showChecklist && (
        <div role="status">
          <ol aria-label="Decision and follow-up" className="flex flex-col gap-1 text-sm">
            <li>Decision saved.</li>
            <li className="flex flex-wrap items-center gap-2">
              {recording === 'paused' ? (
                <span>Follow-up: not available here. Follow-ups cannot be recorded in this environment.</span>
              ) : notLinkable ? (
                <span>{words.followupNotLinkable}</span>
              ) : stepMissed ? (
                <span>Follow-up: not yet scheduled. Reopen this decision and try scheduling the follow-up again.</span>
              ) : guidedStarted ? (
                <>
                  <span>Follow-up: scheduling started. Its result is reported below.</span>
                  {scheduleFollowup}
                </>
              ) : (
                <>
                  <span>Follow-up: not requested.</span>
                  {scheduleFollowup}
                </>
              )}
            </li>
          </ol>
        </div>
      )}
      {current?.response ? <p className="font-medium">Current decision: {decisionLabels[current.response]}</p> : <p>No decisions recorded.</p>}
      {current && (
        <p className="text-sm">
          {current.detailCodes.map((code) => CDR_CODE_LABELS[code]).join(' · ')}
          {current.reviewBy ? ` · Review by ${current.reviewBy}` : ''}
        </p>
      )}
      {!eligible && (
        <p className="text-sm text-warning">{onlyDisputed ? EVIDENCE_DISPUTED : `New decisions are unavailable for this result. State: ${history.basis.join(', ')}.`}</p>
      )}
      {notLinkable && !showChecklist && <p className="text-sm text-muted-foreground">{words.followupNotLinkable}</p>}
      {editing ? (
        <DecisionForm
          history={history}
          kind={editing}
          initial={head}
          subject={drugPresentation({ name: result.drug }).displayName}
          restingOn={
            result.genes
              .map((geneName) => {
                const state = evaluation.geneStates.find((entry) => entry.gene === geneName);
                return state?.phenotype ? `${geneName} ${state.phenotype}` : geneName;
              })
              .join('; ') || undefined
          }
          basisText={formatStoredResultBasis(evaluation, result)}
          followup={notLinkable ? 'not-linkable' : editing !== 'decision' ? undefined : recording === 'paused' ? 'paused' : followupBusy ? undefined : 'offer'}
          onCancel={() => reload()}
          onSaved={(next) => {
            wanted.current = next.followup ? { due: next.due } : null;
            setStepMissed(false);
            reload(true);
          }}
          onStale={onStale}
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {canWrite && (
              <Button
                size="sm"
                onClick={() => {
                  setSaved(false);
                  setEditing('decision');
                }}
              >
                Record decision
              </Button>
            )}
            {canWrite && author && (
              <>
                <Button size="sm" variant="outline" onClick={() => setEditing('amendment')}>
                  Correct decision
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing('entered-in-error')}>
                  Withdraw entry
                </Button>
              </>
            )}
            {!showChecklist && scheduleFollowup}
            <Button size="sm" variant="ghost" onClick={() => reload()}>
              Refresh decision history
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={!recordText} onClick={() => void handleCopyRecord()}>
              {copyState === 'copied' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : 'Copy decision record'}
            </Button>
            <span role="status" className="sr-only">
              {copyState === 'copied' ? 'Decision record copied.' : copyState === 'failed' ? 'Decision record could not be copied.' : ''}
            </span>
          </div>
          {!recordText && <p className="text-sm text-muted-foreground">Decision note is loading.</p>}
        </>
      )}
      {history.entries.length > 0 && (
        <>
          <Button size="sm" variant="ghost" aria-expanded={showHistory} onClick={() => setShowHistory((value) => !value)}>
            Decision history ({history.entries.length})
          </Button>
          {showHistory && (
            <ol aria-label="Decision entries" className="divide-y divide-border">
              {[...history.entries].reverse().map((entry) => (
                <li key={entry.id} className="flex flex-col gap-1 py-3 text-sm">
                  <p className="font-medium">
                    {entry.entryKind === 'entered-in-error' ? 'Entry withdrawn' : `${entry.entryKind === 'amendment' ? 'Correction: ' : ''}${decisionLabels[entry.response!]}`}
                  </p>
                  {entry.detailCodes.length > 0 && <p>{entry.detailCodes.map((code) => CDR_CODE_LABELS[code]).join(' · ')}</p>}
                  {entry.reviewBy && <p>Review by {entry.reviewBy}</p>}
                  <p className="wrap-anywhere">
                    Recorded {new Date(entry.createdAt).toLocaleString()} · {clinicianLabel(entry.createdBy, actor, 'You')}
                  </p>
                  {entry.note && <DecisionNote note={entry.note} {...(entry.id === current?.id ? { load: noteLoad, onRetry: () => setNoteAttempt((n) => n + 1) } : {})} />}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
