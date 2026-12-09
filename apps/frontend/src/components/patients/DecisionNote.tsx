import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { useEffect, useState } from 'react';
import type { NoteDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { readDecisionNote, type DecisionNoteLoad } from '@/lib/clinicianDecisions';

/**
 * One decision note read, shared by the DecisionPanel and the history list so a note is read once: the panel reads
 * the current entry's note for the copy record and passes the load down, and every other entry reads its own.
 * A null note reads nothing and reports `none`.
 */
export function useDecisionNote(note: { id: string; bodySha256: string } | null | undefined, attempt: number): DecisionNoteLoad {
  const { apiFetch } = useAuth();
  const [value, setValue] = useState<NoteDto | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!note) {
      setValue(null);
      setError(false);
      return;
    }
    const controller = new AbortController();
    readDecisionNote(apiFetch, note, controller.signal).then(
      (loaded) => {
        if (!controller.signal.aborted) {
          setValue(loaded);
          setError(false);
        }
      },
      () => {
        if (!controller.signal.aborted) setError(true);
      },
    );
    return () => controller.abort();
  }, [apiFetch, note, attempt]);
  if (!note) return { status: 'none' };
  if (error) return { status: 'failed' };
  if (!value) return { status: 'loading' };
  return { status: 'ready', body: value.body, redacted: value.redacted };
}

export function DecisionNote({ note, load, onRetry }: { note: { id: string; bodySha256: string }; load?: DecisionNoteLoad; onRetry?: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const own = useDecisionNote(load ? null : note, attempt);
  const state = load ?? own;
  const retry = onRetry ?? (() => setAttempt((n) => n + 1));
  return state.status === 'failed' ? (
    <div>
      <p role="alert">Decision note could not be loaded.</p>
      <Button variant="outline" size="sm" onClick={retry}>
        Retry note
      </Button>
    </div>
  ) : state.status === 'loading' ? (
    <ContentSkeleton label="Loading note…" variant="compact" />
  ) : state.status === 'none' ? null : (
    <p className="whitespace-pre-wrap wrap-anywhere">{state.redacted ? 'Note redacted.' : state.body}</p>
  );
}
