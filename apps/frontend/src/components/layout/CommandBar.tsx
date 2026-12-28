import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpFromLine, CalendarClock, ChartColumn, CircleHelp, FileText, House, Pause, Search, Settings, UserPlus, Users, X } from 'lucide-react';
import { drugPresentation, type FollowupList, type Role } from '@telesphoros/shared-types';
import { HELP_EN, helpScreenOf, isPatientQuestion, searchHelp } from '@telesphoros/help-content';
import { ADMIN_ROLES, CLINICAL_READ_ROLES, WRITER_ROLES } from '@/auth/roles';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { usePatientSearch } from '@/hooks/usePatientSearch';
import { readFollowups } from '@/lib/patientFollowups';
import { readHeldResults, type HeldRow } from '@/lib/heldResults';
import { requestOpenHelp } from '@/lib/helpEvents';
import { WORKSPACE_PATH } from '@/lib/localWorkspace';
import { cn } from '@/lib/utils';

type ActionCommandItem = { kind: 'action'; id: string; label: string; group: 'Actions'; keywords: string; run: () => void; icon: typeof House };

type CommandItem =
  | ActionCommandItem
  | { kind: 'patient'; id: string; label: string; group: 'Patients'; run: () => void }
  | { kind: 'help'; id: string; label: string; group: 'Help articles'; run: () => void }
  | { kind: 'open-work'; id: string; label: string; group: 'Your open work'; run: () => void; icon: typeof House };

/** The open work behind the ⌘K group: the clinician's overdue follow-ups and the clinic's held results, as loaded. */
type OpenWork = { kind: 'loaded'; overdue: FollowupList | null; heldRows: HeldRow[]; heldTotal: number } | { kind: 'failed' };

const OPEN_WORK_SHOWN = 3;

const PATIENT_SEARCH_DEBOUNCE_MS = 180;

/**
 * Slice 2: zero-animation keyboard Command Bar (⌘K / Ctrl+K). Deterministic product navigation, role-filtered actions, live synthetic
 * patient jump (reusing usePatientSearch), and Help article jump. Never answers clinical questions about a patient.
 */
export function CommandBar({ open, onClose, roles }: { open: boolean; onClose: () => void; roles: readonly Role[] }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { apiFetch } = useAuth();
  const listId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [openWork, setOpenWork] = useState<OpenWork | null>(null);
  const { state: patientSearchState, search: runPatientSearch, reset: resetPatientSearch } = usePatientSearch();

  const canRead = roles.some((role) => CLINICAL_READ_ROLES.includes(role));
  const canWrite = roles.some((role) => WRITER_ROLES.includes(role));
  const canFollowUp = canRead && roles.some((role) => role === 'clinician' || role === 'reviewer');
  const isAdmin = roles.some((role) => ADMIN_ROLES.includes(role));
  const allowPatientSearch = canRead && !pathname.startsWith('/local-');

  const trimmed = query.trim();
  const isRawPatientQuestion = trimmed.length > 0 && isPatientQuestion(trimmed);
  const isBareSyntheticLabel = /^syn-[a-z0-9-]+$/i.test(trimmed);
  const patientQuestion = isRawPatientQuestion && !isBareSyntheticLabel;

  // "Your open work" is read only while the palette is open, from the same reads the worklist uses; a role that reads neither makes no
  // request at all. A failed read shows one line and no group, never stale items.
  // The previous load's items are cleared when the palette opens or closes, adjusted during render: state must not be set inside the effect, and a stale list must never show while the new load is in flight.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setOpenWork(null);
  }
  useEffect(() => {
    if (!open || (!canRead && !canFollowUp)) return;
    const controller = new AbortController();
    Promise.all([
      canFollowUp ? readFollowups(apiFetch, undefined, 1, undefined, controller.signal, { assignment: 'mine', status: 'overdue' }) : Promise.resolve(null),
      canRead ? readHeldResults(apiFetch, controller.signal) : Promise.resolve(null),
    ])
      .then(([overdue, held]) => {
        if (controller.signal.aborted) return;
        setOpenWork({
          kind: 'loaded',
          overdue,
          heldRows: held?.state === 'listed' ? held.rows : [],
          heldTotal: held?.state === 'listed' ? held.total : 0,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setOpenWork({ kind: 'failed' });
      });
    return () => controller.abort();
  }, [open, canRead, canFollowUp, apiFetch]);

  const close = useCallback(() => {
    setQuery('');
    setActiveIndex(0);
    resetPatientSearch();
    onClose();
  }, [onClose, resetPatientSearch]);

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (open && !panel.open) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      panel.showModal();
      input.current?.focus();
    } else if (!open && panel.open) {
      panel.close();
      if (returnFocus.current?.isConnected) returnFocus.current.focus();
    }
  }, [open]);

  useEffect(() => {
    const panel = dialog.current;
    if (!panel || !open) return;
    let startedInside = false;
    const onPointerDown = (event: PointerEvent) => {
      startedInside = event.target !== panel;
    };
    const onClick = (event: MouseEvent) => {
      const ignore = startedInside;
      startedInside = false;
      if (!ignore && event.target === panel) close();
    };
    panel.addEventListener('pointerdown', onPointerDown);
    panel.addEventListener('click', onClick);
    return () => {
      panel.removeEventListener('pointerdown', onPointerDown);
      panel.removeEventListener('click', onClick);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open || !allowPatientSearch || patientQuestion || trimmed.length < 2) {
      resetPatientSearch();
      return;
    }
    const timer = setTimeout(() => runPatientSearch(trimmed), PATIENT_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [open, allowPatientSearch, patientQuestion, trimmed, runPatientSearch, resetPatientSearch]);

  const actions = useMemo<CommandItem[]>(() => {
    const go = (to: string) => () => {
      close();
      void navigate(to);
    };
    const list: ActionCommandItem[] = [
      ...(canRead
        ? [
            {
              kind: 'action' as const,
              id: 'action-home',
              label: 'Home (Worklist)',
              group: 'Actions' as const,
              keywords: 'home worklist start',
              run: go(WORKSPACE_PATH),
              icon: House,
            },
          ]
        : []),
      ...(canRead
        ? [
            {
              kind: 'action' as const,
              id: 'action-patients',
              label: 'Patients',
              group: 'Actions' as const,
              keywords: 'patients roster find search',
              run: go('/patients'),
              icon: Users,
            },
          ]
        : []),
      ...(canWrite
        ? [
            {
              kind: 'action' as const,
              id: 'action-add-patient',
              label: 'Add a patient',
              group: 'Actions' as const,
              keywords: 'add new create patient',
              run: go('/patients/new'),
              icon: UserPlus,
            },
          ]
        : []),
      ...(canRead
        ? [{ kind: 'action' as const, id: 'action-reports', label: 'Reports', group: 'Actions' as const, keywords: 'reports list files', run: go('/reports'), icon: FileText }]
        : []),
      ...(canWrite
        ? [
            {
              kind: 'action' as const,
              id: 'action-upload',
              label: 'Attach a report',
              group: 'Actions' as const,
              keywords: 'attach upload report file json pdf',
              run: go('/reports/upload'),
              icon: ArrowUpFromLine,
            },
          ]
        : []),
      ...(canFollowUp
        ? [
            {
              kind: 'action' as const,
              id: 'action-followups',
              label: 'Follow-ups',
              group: 'Actions' as const,
              keywords: 'followups follow-ups reminders overdue',
              run: go('/follow-ups'),
              icon: CalendarClock,
            },
          ]
        : []),
      ...(isAdmin
        ? [{ kind: 'action' as const, id: 'action-usage', label: 'Usage', group: 'Actions' as const, keywords: 'usage admin storage', run: go('/usage'), icon: ChartColumn }]
        : []),
      { kind: 'action', id: 'action-settings', label: 'Settings', group: 'Actions', keywords: 'settings theme appearance account', run: go('/settings'), icon: Settings },
      {
        kind: 'action',
        id: 'action-help',
        label: 'Open Help',
        group: 'Actions',
        keywords: 'ai assistance assistant help chat documentation guide faq',
        run: () => {
          close();
          requestOpenHelp();
        },
        icon: CircleHelp,
      },
    ];
    if (patientQuestion) return [];
    if (!trimmed) return list;
    const needle = trimmed.toLowerCase();
    return list.filter((item) => item.label.toLowerCase().includes(needle) || item.keywords.includes(needle));
  }, [canRead, canWrite, canFollowUp, isAdmin, trimmed, patientQuestion, navigate, close]);

  const patientItems = useMemo<CommandItem[]>(() => {
    if (!allowPatientSearch || patientQuestion || patientSearchState.status !== 'found') return [];
    return patientSearchState.patients.slice(0, 5).map((patient) => ({
      kind: 'patient' as const,
      id: `patient-${patient.id}`,
      label: patient.label,
      group: 'Patients' as const,
      run: () => {
        close();
        void navigate(`/patients/${patient.id}`);
      },
    }));
  }, [allowPatientSearch, patientQuestion, patientSearchState, navigate, close]);

  const helpItems = useMemo<CommandItem[]>(() => {
    if (trimmed.length < 2 || isRawPatientQuestion) return [];
    const results = searchHelp(trimmed, HELP_EN.articles, [], helpScreenOf(pathname), roles);
    return results.hits
      .filter((hit) => hit.kind === 'article')
      .slice(0, 3)
      .map((hit) => ({
        kind: 'help' as const,
        id: `help-${hit.article.id}`,
        label: hit.article.title,
        group: 'Help articles' as const,
        run: () => {
          close();
          requestOpenHelp(hit.article.id);
        },
      }));
  }, [trimmed, isRawPatientQuestion, roles, pathname, close]);

  const openWorkItems = useMemo<CommandItem[]>(() => {
    // The group is a starting point, not a search result: it shows only before anything is typed.
    if (patientQuestion || trimmed || !openWork || openWork.kind !== 'loaded') return [];
    const go = (to: string) => () => {
      close();
      void navigate(to);
    };
    const items: CommandItem[] = [];
    if (canFollowUp && openWork.overdue) {
      for (const entry of openWork.overdue.items.slice(0, OPEN_WORK_SHOWN)) {
        items.push({
          kind: 'open-work' as const,
          id: `open-work-followup-${entry.threadId}`,
          label: `Overdue follow-up: ${entry.patientLabel} · ${drugPresentation({ name: entry.medicationName }).displayName}`,
          group: 'Your open work' as const,
          run: go(`/patients/${entry.patientId}?followup=${entry.threadId}#followups`),
          icon: CalendarClock,
        });
      }
    }
    if (canRead) {
      for (const row of openWork.heldRows.slice(0, OPEN_WORK_SHOWN)) {
        items.push({
          kind: 'open-work' as const,
          id: `open-work-held-${row.evaluationId}`,
          label: `Held result: ${row.label ?? row.patientId}`,
          group: 'Your open work' as const,
          run: go(`/patients/${row.patientId}#patient-results`),
          icon: Pause,
        });
      }
    }
    return items;
  }, [patientQuestion, trimmed, openWork, canFollowUp, canRead, navigate, close]);

  const items = useMemo(() => [...openWorkItems, ...actions, ...patientItems, ...helpItems], [openWorkItems, actions, patientItems, helpItems]);
  const clampedActive = items.length === 0 ? -1 : Math.min(activeIndex, items.length - 1);
  const activeItem = clampedActive >= 0 ? items[clampedActive] : undefined;

  return (
    <dialog
      ref={dialog}
      id="command-bar"
      aria-modal="true"
      aria-label="Quick jump"
      className="command-bar"
      onCancel={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          close();
        }
      }}
      onClose={(event) => {
        if (event.target === event.currentTarget && !event.currentTarget.open) close();
      }}
    >
      <div className="flex items-center gap-2 border-b border-divider px-3 py-2">
        <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-label="Quick jump"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={activeItem ? `${listId}-${activeItem.id}` : undefined}
          placeholder="Jump to a page, patient label, or Help article…"
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              if (items.length > 0) setActiveIndex((current) => (current + 1) % items.length);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              if (items.length > 0) setActiveIndex((current) => (current <= 0 ? items.length - 1 : current - 1));
            } else if (event.key === 'Enter' && activeItem) {
              event.preventDefault();
              activeItem.run();
            }
          }}
          className="min-h-control min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
        />
        <Button variant="ghost" size="sm" aria-label="Close quick jump" onClick={close}>
          <X aria-hidden="true" className="size-4" />
        </Button>
      </div>
      <div id={listId} role="listbox" aria-label="Quick jump results" className="command-bar-results flex flex-col gap-2 p-2">
        {patientQuestion ? (
          <p role="status" className="px-2 py-3 text-sm text-muted-foreground">
            Quick jump navigates the app and Help articles only. It does not answer clinical questions about a patient.
          </p>
        ) : (
          <>
            {(['Your open work', 'Actions', 'Patients', 'Help articles'] as const).map((group) => {
              const groupItems = items.filter((item) => item.group === group);
              if (groupItems.length === 0) return null;
              return (
                <div key={group} role="group" aria-label={group} className="flex flex-col gap-0.5">
                  <p aria-hidden="true" className="px-2 py-1 text-xs font-medium text-muted-foreground">
                    {group}
                  </p>
                  {group === 'Your open work' && openWork?.kind === 'loaded' && (
                    <p className="px-2 py-1 text-xs text-muted-foreground">
                      {openWork.overdue
                        ? `${openWork.overdue.items.length}${openWork.overdue.hasMore ? '+' : ''} overdue follow-up${openWork.overdue.items.length === 1 && !openWork.overdue.hasMore ? '' : 's'} assigned to you`
                        : 'Overdue follow-ups unavailable'}{' '}
                      · {`${openWork.heldTotal} report${openWork.heldTotal === 1 ? '' : 's'} with held results`}
                    </p>
                  )}
                  {groupItems.map((item) => {
                    const index = items.indexOf(item);
                    const selected = index === clampedActive;
                    return (
                      <div
                        key={item.id}
                        id={`${listId}-${item.id}`}
                        role="option"
                        aria-selected={selected}
                        tabIndex={-1}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={item.run}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            item.run();
                          }
                        }}
                        className={cn(
                          'flex min-h-control cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm font-medium',
                          selected ? 'bg-muted text-primary' : 'text-foreground hover:bg-muted',
                        )}
                      >
                        {item.kind === 'action' && <item.icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
                        {item.kind === 'open-work' && <item.icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
                        {item.kind === 'patient' && <Users aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
                        {item.kind === 'help' && <CircleHelp aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
                        <span className={cn('min-w-0 flex-1 truncate', item.kind === 'patient' && 'slashed-zero')}>{item.label}</span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {allowPatientSearch && patientSearchState.status === 'searching' && (
              <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
                Searching patients…
              </p>
            )}
            {(canRead || canFollowUp) && !trimmed && !patientQuestion && openWork === null && (
              <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
                Loading your open work…
              </p>
            )}
            {(canRead || canFollowUp) && !trimmed && !patientQuestion && openWork?.kind === 'failed' && (
              <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
                Your open work could not be loaded.
              </p>
            )}
            {allowPatientSearch && patientSearchState.status === 'failed' && (
              <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
                {patientSearchState.message}
              </p>
            )}
            {items.length === 0 && patientSearchState.status !== 'searching' && (
              <p role="status" className="px-2 py-3 text-sm text-muted-foreground">
                No matching pages, patients, or Help articles.
              </p>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
