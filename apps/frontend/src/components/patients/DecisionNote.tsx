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
  // The note read is keyed on the note id: it starts only once a concrete id is on screen, never on a note
  // that is still loading in (null) or one whose id is not a usable string.
  const noteId = typeof note?.id === 'string' && note.id.length > 0 ? note.id : null;
  const [state, setState] = useState<{ value: NoteDto | null; error: boolean; noteId: string | null; attempt: number }>(() => ({
    value: null,
    error: false,
    noteId,
    attempt,
  }));
  // The load belongs to the note on screen: when the note or the retry attempt changes, its answer goes back to
  // "not read yet" during render, so no state is set inside the effect below.
  if (state.noteId !== noteId || state.attempt !== attempt) {
    setState({ value: null, error: false, noteId, attempt });
  }
  useEffect(() => {
    if (!note || !noteId) return;
    const controller = new AbortController();
    readDecisionNote(apiFetch, note, controller.signal).then(
      (loaded) => {
        if (!controller.signal.aborted) setState({ value: loaded, error: false, noteId, attempt });
      },
      () => {
        if (!controller.signal.aborted) setState((previous) => ({ ...previous, error: true }));
      },
    );
    return () => controller.abort();
  }, [apiFetch, note, noteId, attempt]);
  if (!note || !noteId) return { status: 'none' };
  if (state.error) return { status: 'failed' };
  if (!state.value) return { status: 'loading' };
  return { status: 'ready', body: state.value.body, redacted: state.value.redacted };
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
