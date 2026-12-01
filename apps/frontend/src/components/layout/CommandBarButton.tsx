import { lazy, Suspense, useEffect, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { LazyTooltip } from '@/components/arc/LazyTooltip';
import { cn } from '@/lib/utils';

// Load CommandBar and its patient/help search imports only when triggered, keeping the initial sidebar bundle small.
const CommandBar = lazy(() => import('./CommandBar').then((module) => ({ default: module.CommandBar })));

/**
 * Slice 2: sidebar trigger and global ⌘K / Ctrl+K listener for the zero-animation Command Bar. Rendered into document.body via portal so it
 * opens cleanly on mobile when the sidebar menu is collapsed.
 */
export function CommandBarButton({ iconsOnly, onKeyDown }: { iconsOnly: boolean; onKeyDown: (event: KeyboardEvent<HTMLElement>) => void }) {
  const { roles } = useAuth();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const onGlobalKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setLoaded(true);
        setOpen((current) => !current);
      }
    };
    document.addEventListener('keydown', onGlobalKey);
    return () => document.removeEventListener('keydown', onGlobalKey);
  }, []);

  return (
    <>
      <LazyTooltip label={iconsOnly ? 'Quick jump (Ctrl+K)' : undefined} side="right">
        <button
          type="button"
          onKeyDown={onKeyDown}
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+K Meta+K"
          onClick={() => {
            setLoaded(true);
            setOpen(true);
          }}
          className={cn(
            'flex min-h-control w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium text-muted-foreground hover:bg-muted',
            open && 'bg-muted text-primary',
          )}
        >
          <Search aria-hidden="true" className="size-4 shrink-0" />
          <span className="workspace-link-label flex min-w-0 flex-1 items-center justify-between gap-2">
            <span>Quick jump</span>
            <kbd className="rounded-sm border border-divider bg-panel px-1.5 py-0.5 font-mono text-xs text-muted-foreground">⌘K</kbd>
          </span>
        </button>
      </LazyTooltip>
      {loaded &&
        createPortal(
          <Suspense fallback={null}>
            <CommandBar open={open} onClose={() => setOpen(false)} roles={roles} />
          </Suspense>,
          document.body,
        )}
    </>
  );
}
