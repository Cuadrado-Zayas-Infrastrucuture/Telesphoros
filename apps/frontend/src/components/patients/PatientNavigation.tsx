import { type KeyboardEvent, useRef } from 'react';
import { CalendarDays, ChartSpline, ClipboardList, Contact, Dna, FlaskConical, History, Pill } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Skeleton } from '@/components/ui/Skeleton';
import { type PatientTab, patientTarget, withTab } from '@/lib/patientTabs';
import { cn } from '@/lib/utils';
import { PATIENT_PAGE_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';

const icons = { medications: Pill, genes: Dna, lab: FlaskConical, history: History };

/** One tab stop for the panels. Shortcuts below it link into History without remounting any of the panels. */
export function PatientNavigation({
  id,
  tabs,
  active,
  wide,
  held,
  canReadResults,
  onChoose,
}: {
  id: string;
  tabs: readonly PatientTab[];
  active: PatientTab;
  wide: boolean;
  held: boolean;
  canReadResults: boolean;
  onChoose: (tab: PatientTab) => void;
}) {
  const location = useLocation();
  const words = useWords(PATIENT_PAGE_WORDS);
  const tabButtons = useRef(new Map<PatientTab, HTMLButtonElement>());
  const labels = useTabLabels();
  const onTabKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    const key = wide && event.key === 'ArrowDown' ? 'ArrowRight' : wide && event.key === 'ArrowUp' ? 'ArrowLeft' : event.key;
    const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[key];
    if (next === undefined) return;
    event.preventDefault();
    onChoose(tabs[next]!);
    tabButtons.current.get(tabs[next]!)?.focus();
  };

  const shortcuts = [
    { hash: '#timeline-heading', label: words.timeline, icon: ChartSpline, show: tabs.includes('genes') },
    { hash: '#patient-results', label: words.results, icon: ClipboardList, show: canReadResults },
    { hash: '#followups', label: words.followups, icon: CalendarDays, show: canReadResults },
    { hash: '#demographics-heading', label: words.demographics, icon: Contact, show: true },
  ];
  return (
    <div className={wide ? 'sticky top-4 w-44 shrink-0 rounded-xl border border-divider bg-panel p-1.5' : 'min-w-0'}>
      <div
        role="tablist"
        aria-label={words.tabsLabel}
        aria-orientation={wide ? 'vertical' : 'horizontal'}
        className={wide ? 'flex flex-col gap-1' : 'flex flex-wrap rounded-xl border border-divider bg-panel p-1'}
      >
        {tabs.map((tab, index) => {
          const Icon = icons[tab];
          const selected = tab === active;
          return (
            <button
              key={tab}
              ref={(element) => {
                if (element) tabButtons.current.set(tab, element);
                else tabButtons.current.delete(tab);
              }}
              id={`${id}-tab-${tab}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`${id}-panel-${tab}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChoose(tab)}
              onKeyDown={(event) => onTabKeyDown(index, event)}
              className={cn(
                'flex min-h-control items-center gap-2 rounded-lg text-sm',
                wide ? 'px-3' : 'grow justify-center px-1.5',
                selected ? 'bg-muted font-semibold text-primary' : 'font-medium hover:bg-surface',
              )}
            >
              {wide && <Icon aria-hidden="true" className="size-5" />}
              {labels[tab]}
            </button>
          );
        })}
      </div>
      {!held && (
        <nav aria-label={words.shortcuts} className={wide ? 'mt-2 flex flex-col border-t border-divider pt-3' : 'flex flex-wrap justify-between gap-x-2'}>
          {wide && (
            <span aria-hidden="true" className="mb-1 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {words.shortcuts}
            </span>
          )}
          {shortcuts
            .filter((link) => link.show)
            .map(({ hash, label, icon: Icon }) => (
              <Link
                key={hash}
                replace
                to={{ search: withTab(location.search, 'history'), hash }}
                aria-current={location.hash === hash ? 'location' : undefined}
                className={cn(
                  'flex min-h-control items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline',
                  wide && 'rounded-lg px-3 hover:bg-surface',
                  location.hash === hash && 'font-semibold text-primary',
                )}
              >
                {wide && <Icon aria-hidden="true" className="size-5" />}
                {label}
              </Link>
            ))}
        </nav>
      )}
    </div>
  );
}

function useTabLabels() {
  const words = useWords(PATIENT_PAGE_WORDS);
  const labels: Record<PatientTab, string> = { medications: words.tabMedications, genes: words.tabGenes, lab: words.tabLab, history: words.tabHistory };
  return labels;
}

/** Size each placeholder with its translated label, without creating focusable tabs. */
export function PatientNavigationSkeleton({ tabs, wide }: { tabs: PatientTab[]; wide: boolean }) {
  const labels = useTabLabels();
  const location = useLocation();
  const active = patientTarget(location, tabs).tab;
  return (
    <div aria-hidden="true" className={wide ? 'flex w-44 shrink-0 flex-col gap-1 rounded-xl border border-divider p-1.5' : 'flex flex-wrap rounded-xl border border-divider p-1'}>
      {tabs.map((tab) => (
        <Skeleton key={tab} className={cn('flex min-h-control items-center text-sm', wide ? 'px-3' : 'grow px-1.5', active === tab ? 'font-semibold' : 'font-medium')}>
          <span className="invisible">{labels[tab]}</span>
        </Skeleton>
      ))}
    </div>
  );
}
