import { type KeyboardEvent, useId, useRef, useState } from 'react';
import type { GenomicCheck, GenomicCheckWord, GenomicProfileDto } from '@telesphoros/shared-types';
import { GenomicCheckRow } from '@/components/patients/GenomicCheckRow';
import { GenomicClassMatrix } from '@/components/patients/GenomicClassMatrix';
import { GenomicConsultExportPanel } from '@/components/patients/GenomicConsultExportPanel';
import { HandoverExportPanel } from '@/components/patients/HandoverExportPanel';
import { GenomicDrugCheck } from '@/components/patients/GenomicDrugCheck';
import { GenomicGeneCards } from '@/components/patients/GenomicGeneCards';
import { GenomicGeneCoverageView } from '@/components/patients/GenomicGeneCoverageView';
import { GenomicWhatIfSandbox } from '@/components/patients/GenomicWhatIfSandbox';
import { Button } from '@/components/ui/Button';
import { InfoButton } from '@/components/ui/InfoButton';
import { awaitingLine, coverageLine, NOTICE_WORDS, PROFILE_WORDS, summaryLine, untestedGenes, VIEW_WORDS } from '@/lib/genomicProfileWords';
import { PGX_EXPORT_WORDS } from '@/lib/pgxExportWords';
import { HANDOVER_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';
import { wordLabel } from '@/lib/resultStatus';

type MedicationFilter = 'all' | GenomicCheckWord;
type ProfileView = 'medications' | 'classes' | 'genes' | 'what-if';

function matchesFilter(check: GenomicCheck, filter: MedicationFilter): boolean {
  return filter === 'all' || check.word === filter;
}

/**
 * The loaded profile, in the order of decision B-D1, paired with the accessible view switcher (`Medications & checks` |
 * `By clinical class` | `By gene & panel coverage` | `What-if sandbox (simulation)`) and read-only SBAR / Patient PGx Wallet Card export (Spec 060).
 * Under the medications heading, one line always says what the medication check covers, or that it is not running yet (spec 045 N3-D2),
 * so a row with no notice never reads as "no interaction"; the ⓘ gives the full text.
 */
export function GenomicProfileBody({ profile, patientId }: { profile: GenomicProfileDto; patientId: string }) {
  const awaiting = awaitingLine(profile.awaitingLinkReview.length);
  const [about, setAbout] = useState(false);
  const [filter, setFilter] = useState<MedicationFilter>('all');
  const [view, setView] = useState<ProfileView>('medications');
  const [exportOpen, setExportOpen] = useState(false);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const handoverWords = useWords(HANDOVER_WORDS);
  // The scenario a medication row or a drug check asked the sandbox to open with; the key remounts the sandbox, so the seed is fresh.
  const [sandboxSeed, setSandboxSeed] = useState<{ stop: string[]; add: string[] } | null>(null);
  const [sandboxKey, setSandboxKey] = useState(0);
  const baseId = useId();
  const medsTabRef = useRef<HTMLButtonElement>(null);
  const classesTabRef = useRef<HTMLButtonElement>(null);
  const genesTabRef = useRef<HTMLButtonElement>(null);
  const whatIfTabRef = useRef<HTMLButtonElement>(null);

  const openSandbox = (seed: { stop: string[]; add: string[] }) => {
    setSandboxSeed(seed);
    setSandboxKey((n) => n + 1);
    setView('what-if');
    whatIfTabRef.current?.focus();
  };

  const total = profile.medications.length;
  const countFor = (word: GenomicCheckWord) => profile.medications.filter((check) => check.word === word).length;
  const visible = profile.medications.filter((check) => matchesFilter(check, filter));
  // One bucket per outcome word, in the rows' own labels: the two no-guidance words mean different things and are never lumped as "Other".
  const filterWords: GenomicCheckWord[] = ['review', 'held', 'no-recommendation', 'no-guideline-loaded'];
  const filterChoices: { key: MedicationFilter; label: string }[] = [
    { key: 'all', label: `All (${total})` },
    ...filterWords.map((word) => ({ key: word, label: `${wordLabel(word)} (${countFor(word)})` })),
  ];

  const views: ReadonlyArray<{ key: ProfileView; label: string; ref: React.RefObject<HTMLButtonElement | null> }> = [
    { key: 'medications', label: VIEW_WORDS.medicationsTab, ref: medsTabRef },
    { key: 'classes', label: VIEW_WORDS.classesTab, ref: classesTabRef },
    { key: 'genes', label: VIEW_WORDS.genesTab, ref: genesTabRef },
    { key: 'what-if', label: VIEW_WORDS.whatIfTab, ref: whatIfTabRef },
  ];

  const onTabKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % views.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + views.length) % views.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = views.length - 1;
    if (next === null) return;
    event.preventDefault();
    const target = views[next]!;
    setView(target.key);
    target.ref.current?.focus();
  };

  const activeTabId = `${baseId}-tab-${view}`;
  const activePanelId = `${baseId}-panel-${view}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2">
        <p className="font-medium">{summaryLine(profile)}</p>
        <div className="flex flex-wrap gap-2">
          {!exportOpen && (
            <Button type="button" size="sm" variant="outline" onClick={() => setExportOpen(true)}>
              {PGX_EXPORT_WORDS.openButton}
            </Button>
          )}
          {!handoverOpen && (
            <Button type="button" size="sm" variant="outline" onClick={() => setHandoverOpen(true)}>
              {handoverWords.openButton}
            </Button>
          )}
        </div>
      </div>
      {exportOpen && <GenomicConsultExportPanel profile={profile} onClose={() => setExportOpen(false)} />}
      {handoverOpen && <HandoverExportPanel patientId={patientId} onClose={() => setHandoverOpen(false)} />}
      {awaiting && (
        <p role="status" className="rounded-lg bg-warning-surface px-3 py-2 text-sm">
          {awaiting}
        </p>
      )}
      {profile.capped && <p className="text-sm font-medium text-warning">{PROFILE_WORDS.capped}</p>}

      <div role="tablist" aria-label={VIEW_WORDS.tablistLabel} className="flex flex-wrap gap-2 border-b border-divider pb-3">
        {views.map((item, index) => {
          const selected = view === item.key;
          return (
            <Button
              key={item.key}
              ref={item.ref}
              id={`${baseId}-tab-${item.key}`}
              role="tab"
              type="button"
              size="sm"
              variant={selected ? 'default' : 'outline'}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${item.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setView(item.key)}
              onKeyDown={(event) => onTabKeyDown(index, event)}
            >
              {item.label}
            </Button>
          );
        })}
      </div>

      <div role="tabpanel" id={activePanelId} aria-labelledby={activeTabId} className="flex flex-col gap-6">
        {view === 'medications' ? (
          <>
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1">
                  <h3 id="genomic-medications-heading" className="font-semibold">
                    {PROFILE_WORDS.medicationsHeading}
                  </h3>
                  <InfoButton label={NOTICE_WORDS.aboutLabel} open={about} controls="genomic-medications-about" onToggle={() => setAbout((value) => !value)} />
                </div>
                {profile.modifierLists?.loaded === true ? (
                  <p className="text-sm text-muted-foreground">{coverageLine(profile)}</p>
                ) : (
                  <p className="rounded-lg bg-warning-surface px-3 py-2 text-sm font-medium">{coverageLine(profile)}</p>
                )}
                {about && (
                  <p id="genomic-medications-about" className="text-sm text-muted-foreground">
                    {NOTICE_WORDS.about}
                  </p>
                )}
              </div>
              {total > 0 && (
                <div role="group" aria-label="Filter checked medications" className="flex flex-wrap gap-2">
                  {filterChoices.map((choice) => (
                    <Button
                      key={choice.key}
                      type="button"
                      size="sm"
                      variant={filter === choice.key ? 'default' : 'outline'}
                      aria-pressed={filter === choice.key}
                      onClick={() => setFilter(choice.key)}
                    >
                      {choice.label}
                    </Button>
                  ))}
                </div>
              )}
              {total === 0 ? (
                <p className="text-sm">
                  <a href="#medications-heading" className="font-medium text-primary underline-offset-2 hover:underline">
                    {PROFILE_WORDS.noMedicationsTask}
                  </a>
                </p>
              ) : visible.length === 0 ? (
                <p className="text-sm text-muted-foreground">No current medications match this filter.</p>
              ) : (
                visible.map((check, index) => {
                  const name = check.name ?? check.rxcui;
                  return (
                    <div key={`${check.rxcui}-${index}`} className="flex flex-col gap-1">
                      <GenomicCheckRow check={check} name={name} genes={profile.genes} combination={check.combination ?? false} />
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="self-start"
                        aria-label={`Simulate stopping ${name} in the what-if sandbox (simulation)`}
                        onClick={() => openSandbox({ stop: [check.rxcui], add: [] })}
                      >
                        Simulate stopping this
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
            <GenomicDrugCheck patientId={patientId} onTryAdding={(rxcui) => openSandbox({ stop: [], add: [rxcui] })} />
            <GenomicGeneCards genes={profile.genes} untested={untestedGenes(profile)} />
          </>
        ) : view === 'classes' ? (
          <GenomicClassMatrix profile={profile} />
        ) : view === 'genes' ? (
          <GenomicGeneCoverageView profile={profile} />
        ) : (
          <GenomicWhatIfSandbox key={sandboxKey} profile={profile} patientId={patientId} initialStop={sandboxSeed?.stop ?? []} initialAdd={sandboxSeed?.add ?? []} />
        )}
      </div>
    </div>
  );
}
