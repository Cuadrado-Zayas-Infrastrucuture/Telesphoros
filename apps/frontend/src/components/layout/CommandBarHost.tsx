import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/auth/AuthProvider';

// Load CommandBar and its patient/help search imports only when triggered, keeping the initial sidebar bundle small.
const CommandBar = lazy(() => import('./CommandBar').then((module) => ({ default: module.CommandBar })));

/**
 * The Quick jump dialog and its global ⌘K / Ctrl+K listener, on every signed-in page. The side menu does not list it (spec 066 CW-D6); the
 * account menu does, for a person without a keyboard. Rendered into document.body so it opens cleanly when the menu is collapsed.
 */
export function CommandBarHost({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { roles } = useAuth();
  const [loaded, setLoaded] = useState(open);
  if (open && !loaded) setLoaded(true);

  useEffect(() => {
    const onGlobalKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener('keydown', onGlobalKey);
    return () => document.removeEventListener('keydown', onGlobalKey);
  }, [open, onOpenChange]);

  if (!loaded) return null;
  return createPortal(
    <Suspense fallback={null}>
      <CommandBar open={open} onClose={() => onOpenChange(false)} roles={roles} />
    </Suspense>,
    document.body,
  );
}
