import { useEffect } from 'react';

const WAIT_MS = 10_000;

/** Brings the element into view and gives it focus. An element that cannot take focus is made focusable, without adding a tab stop. */
function reach(id: string): boolean {
  const target = document.getElementById(id);
  if (!target) return false;
  target.scrollIntoView?.({ block: 'start' });
  if (target.tabIndex < 0) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  return true;
}

/**
 * Takes the person to the section their link named (specs/066 A4). `visit` is new for every link followed, so following the same one twice works
 * twice. A section still being read is waited for, but only until the person does something else: focus is never pulled away from them.
 */
export function useSectionFocus(section: string | null, visit: string) {
  useEffect(() => {
    if (section === null || reach(section)) return;
    const observer = new MutationObserver(() => {
      if (reach(section)) stop();
    });
    const stop = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', stop);
      window.removeEventListener('keydown', stop);
    };
    const timer = window.setTimeout(stop, WAIT_MS);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('pointerdown', stop);
    window.addEventListener('keydown', stop);
    return stop;
  }, [section, visit]);
}
