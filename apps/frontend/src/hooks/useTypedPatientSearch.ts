import { useCallback, useEffect, useRef, useState } from 'react';
import { usePatientSearch } from '@/hooks/usePatientSearch';

/** How long the typing must stop before the server is asked: one request for a code, not one for each letter. */
const TYPING_PAUSE_MS = 250;

/**
 * A field that searches every patient as the person types (spec 040 D4, as amended with spec 066's simpler Home): the server is asked once the
 * typing stops, or at once on Enter. `enabled` is false when the caller already holds every patient, so its own filter covers everyone and
 * nothing is sent. Changing the text drops the search in flight and its answer (PS-12).
 */
export function useTypedPatientSearch(enabled = true) {
  const { state, search, more, reset } = usePatientSearch();
  const [typed, setTyped] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const text = typed.trim();

  const type = useCallback(
    (next: string) => {
      setTyped(next);
      reset();
      clearTimeout(timer.current);
      if (enabled && next.trim()) timer.current = setTimeout(() => search(next.trim()), TYPING_PAUSE_MS);
    },
    [enabled, reset, search],
  );
  /** Enter, or a button: search now. The same text is not sent again while its answer is on the way or on the screen. */
  const submit = useCallback(() => {
    clearTimeout(timer.current);
    if (!enabled || ((state.status === 'searching' || state.status === 'found') && state.text === text)) return;
    search(text);
  }, [enabled, search, state, text]);

  // The pause before the request counts as searching: until an answer arrives, nothing may say there is no match.
  const waiting = enabled && text !== '' && (state.status === 'idle' || state.status === 'searching');
  return { typed, text, state, waiting, type, submit, search, more };
}
