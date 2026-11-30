import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { useEffect, useId, useSyncExternalStore, type ReactElement } from 'react';
import '@/styles/tooltip.css';

const OPEN_DELAY_MS = 250;
const SKIP_DELAY_MS = 300;
const GAP_PX = 8;
const EDGE_PX = 12;

type TooltipStoreSnapshot = { activeId: string | null; skipActive: boolean };
const listeners = new Set<() => void>();
let snapshot: TooltipStoreSnapshot = { activeId: null, skipActive: false };
let skipTimer: ReturnType<typeof setTimeout> | null = null;
let mountedCount = 0;

function emit(next: TooltipStoreSnapshot) {
  if (snapshot.activeId === next.activeId && snapshot.skipActive === next.skipActive) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return snapshot;
}

function openTooltip(id: string) {
  if (skipTimer !== null) {
    clearTimeout(skipTimer);
    skipTimer = null;
  }
  emit({ activeId: id, skipActive: true });
}

function closeTooltip(id: string) {
  if (snapshot.activeId !== id) return;
  emit({ activeId: null, skipActive: true });
  if (skipTimer !== null) clearTimeout(skipTimer);
  skipTimer = setTimeout(() => {
    skipTimer = null;
    if (snapshot.activeId === null) emit({ activeId: null, skipActive: false });
  }, SKIP_DELAY_MS);
}

function registerTooltip(id: string) {
  mountedCount++;
  return () => {
    mountedCount = Math.max(0, mountedCount - 1);
    if (mountedCount === 0) {
      if (skipTimer !== null) {
        clearTimeout(skipTimer);
        skipTimer = null;
      }
      emit({ activeId: null, skipActive: false });
    } else if (snapshot.activeId === id) {
      closeTooltip(id);
    }
  };
}

/**
 * Shows a control's name beside it, on hover and on keyboard focus (specs/042 D1). For icon-only controls: the child keeps its own
 * `aria-label`, and `label` repeats that name for people who see the icon. A fact, a status or a safety statement never lives only
 * here (D3): touch users rarely see a tooltip, and the keyboard never reaches a disabled control's.
 * Without a `label` the child renders as it is, for a control that shows its name in words some of the time (D7).
 * All mounted tooltips share one skip-delay window so the first hover waits 250ms to prevent accidents, then adjacent controls open at 0ms.
 */
export function Tooltip({ label, side = 'top', children }: { label: string | undefined; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactElement }) {
  const id = useId();
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => (label === undefined ? undefined : registerTooltip(id)), [id, label]);
  if (label === undefined) return children;
  const open = state.activeId === id;
  const delay = state.skipActive ? 0 : OPEN_DELAY_MS;
  return (
    <TooltipPrimitive.Provider delayDuration={delay} skipDelayDuration={SKIP_DELAY_MS}>
      <TooltipPrimitive.Root
        open={open}
        delayDuration={delay}
        onOpenChange={(next) => {
          if (next) openTooltip(id);
          else closeTooltip(id);
        }}
      >
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content className="tooltip" side={side} sideOffset={GAP_PX} collisionPadding={EDGE_PX}>
            {label}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
