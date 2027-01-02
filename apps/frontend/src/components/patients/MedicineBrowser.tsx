import { ArrowLeft, ArrowRight, Columns2, Search } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { MedicineDetail } from '@/components/patients/MedicineDetail';
import { comparisonGroups, PrescribingReview } from '@/components/patients/PrescribingReview';
import { MedicineList } from '@/components/patients/MedicineList';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import type { MedicineDecisions } from '@/hooks/useRecordedDecisions';
import { LIST_WORDS as words } from '@/lib/genomicProfileWords';
import { groupMedicines, type MedicineFilter, medicineFilters, medicinesOf } from '@/lib/medicineList';

/** The list and the open medicine share one selection. No search or navigation state leaves this chart. */
export function MedicineBrowser({
  profile,
  decisions,
  canReview,
  visible: chartVisible,
  onSimulateStop,
  children,
}: {
  profile: GenomicProfileDto;
  decisions: MedicineDecisions;
  canReview: boolean;
  visible: boolean;
  onSimulateStop: (rxcui: string) => void;
  children?: ReactNode;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [review, setReview] = useState<{ key: string; profile: GenomicProfileDto } | null>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const [reading, setReading] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MedicineFilter>('all');
  const wide = useMediaQuery('(min-width: 1024px)', true);
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const hint = useId();
  const moveFocus = useRef<'medicine' | 'row' | 'review' | null>(null);
  const medicines = medicinesOf(profile.medications);
  const options: MedicineFilter[] = canReview ? ['all', 'pending', 'held', 'noGuidance', 'recorded'] : ['all', 'guidance', 'held', 'noGuidance'];
  const active = options.includes(filter) ? filter : 'all';
  const needle = query.trim().toLowerCase();
  const matches = medicines.map((medicine) => ({ medicine, filters: medicineFilters(medicine, decisions) }));
  const count = (key: MedicineFilter) => matches.filter((item) => item.filters[key]).length;
  const visible = matches.filter(({ medicine, filters }) => filters[active] && medicine.name.toLowerCase().includes(needle));
  const groups = groupMedicines(visible.map((item) => item.medicine));
  const found = visible.find((item) => item.medicine.key === chosen)?.medicine;
  const open = found ?? groups[0]?.medicines[0];
  // A selected medicine that disappears returns a small screen to the list, never to another detail in its place.
  const showMedicine = reading && found !== undefined;
  const pending = visible.filter((item) => item.filters.pending);
  const current = pending.findIndex((item) => item.medicine.key === open?.key);
  // Follow the displayed order and wrap without ever treating a visit as a decision.
  const next = (pending[current + 1] ?? pending[0])?.medicine;
  const held = count('held');
  const filtered = active !== 'all' || needle.length > 0;
  function choose(key: string, advance = false) {
    if (advance || !wide || (heading.current && heading.current.getBoundingClientRect().top < 0)) moveFocus.current = 'medicine';
    setChosen(key);
    setReading(true);
  }
  useEffect(() => {
    const target = moveFocus.current;
    moveFocus.current = null;
    if (target === 'medicine') {
      // Opening a detail below the fold should expose the guidance and the way back, even if the heading was just visible.
      heading.current?.focus({ preventScroll: true });
      if (!wide || (heading.current && heading.current.getBoundingClientRect().top < 0)) heading.current?.scrollIntoView?.({ block: 'start' });
    }
    if (target === 'review') reviewButton.current?.focus();
    if (target === 'row') rows.current?.querySelector<HTMLElement>('button[aria-current]')?.focus();
  }, [showMedicine, chosen, wide, review]);
  function clear() {
    setQuery('');
    setFilter('all');
    setChosen(null);
    setReading(false);
    search.current?.focus();
  }
  const detailOnly = !wide && showMedicine;
  // A checklist belongs to one visible chart and one response, even if the next patient takes the same drug.
  const comparing = chartVisible && review?.profile === profile && review.key === open?.key;
  if (review && !comparing) setReview(null);
  const groupsToCompare = open ? comparisonGroups(profile, open) : [];
  const target = detailOnly || wide ? next : pending[0]?.medicine;
  const browser = (
    <div className="flex min-w-0 flex-col gap-3">
      {medicines.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-divider bg-panel p-2">
            {detailOnly ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  moveFocus.current = 'row';
                  setReading(false);
                }}
              >
                <ArrowLeft aria-hidden="true" className="size-4" />
                {words.back}
              </Button>
            ) : (
              <>
                <div className="relative min-w-0 grow basis-36">
                  <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-muted-foreground" />
                  <Input
                    ref={search}
                    type="search"
                    aria-label={words.find}
                    placeholder={wide ? words.find : words.search}
                    autoComplete="off"
                    className="bg-panel pl-10 text-sm"
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setReading(false);
                    }}
                  />
                </div>
                <NativeSelect
                  className="w-auto max-w-full grow bg-panel text-sm sm:grow-0"
                  aria-label={words.filter}
                  value={active}
                  onChange={(event) => {
                    setFilter(event.target.value as MedicineFilter);
                    setReading(false);
                  }}
                >
                  {options.map((key) => (
                    <option key={key} value={key}>
                      {key === 'all' ? words.back : words[key]} ({count(key)})
                    </option>
                  ))}
                </NativeSelect>
              </>
            )}
            {canReview && pending.length > 0 && (
              <div className="ml-auto flex items-center gap-2">
                {!detailOnly && <span className="text-sm text-muted-foreground">{words.pendingCount(pending.length)}</span>}
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  aria-describedby={hint}
                  title={words.nextHint}
                  disabled={!target || ((wide || detailOnly) && target.key === open?.key)}
                  onClick={() => {
                    if (target) choose(target.key, true);
                  }}
                >
                  {words.next}
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Button>
                <span id={hint} className="sr-only">
                  {words.nextHint}
                </span>
              </div>
            )}
          </div>
          {canReview && decisions.loading && (
            <span role="status" className="sr-only">
              {words.loadingDecisions}
            </span>
          )}
          {canReview && decisions.partial && <p className="text-sm text-warning">{words.partial}</p>}
          {filtered && !detailOnly && (
            <div className="flex flex-wrap items-center gap-x-3 text-sm">
              <span role="status">
                {decisions.loading && (active === 'pending' || active === 'recorded')
                  ? words.loadingDecisions
                  : visible.length
                    ? words.matching(visible.length, medicines.length)
                    : words.empty}
              </span>
              {held > 0 && active !== 'held' && <span className="text-warning">{words.heldCount(held)}</span>}
              <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={clear}>
                {words.clear}
              </Button>
            </div>
          )}
        </>
      )}
      <div className={open ? 'grid items-start gap-3 lg:grid-cols-5' : undefined}>
        <div ref={rows} role="region" aria-label={words.regionLabel} className={`min-w-0 flex-col gap-4 lg:col-span-2 ${showMedicine ? 'hidden lg:flex' : 'flex'}`}>
          <MedicineList groups={groups} openKey={open?.key ?? null} decisions={decisions} onOpen={choose} />
          {children}
        </div>
        {open && (
          <div className={`min-w-0 lg:col-span-3 ${showMedicine ? '' : 'hidden lg:block'}`}>
            <MedicineDetail
              beforeActions={
                <Button
                  ref={reviewButton}
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setChosen(open.key);
                    setReading(true);
                    setReview({ key: open.key, profile });
                  }}
                >
                  <Columns2 className="size-4" aria-hidden="true" />
                  {groupsToCompare.length ? 'Compare alternatives' : 'Prescribing checklist'}
                </Button>
              }
              key={open.key}
              medicine={open}
              genes={profile.genes}
              headingRef={heading}
              onSimulateStop={onSimulateStop}
            />
          </div>
        )}
      </div>
    </div>
  );
  return (
    <>
      {comparing && open && (
        <PrescribingReview
          profile={profile}
          medicine={open}
          groups={groupsToCompare}
          canReview={canReview}
          onBack={() => {
            setReview(null);
            moveFocus.current = 'review';
          }}
        />
      )}
      <div hidden={comparing}>{browser}</div>
    </>
  );
}
