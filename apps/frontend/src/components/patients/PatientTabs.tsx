import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { PatientDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { CLINICAL_READ_ROLES, WRITER_ROLES } from '@/auth/roles';
import { DemographicsSection } from '@/components/patients/DemographicsSection';
import { GenomicConsultExportPanel } from '@/components/patients/GenomicConsultExportPanel';
import { GenomicGenesSection } from '@/components/patients/GenomicGenesSection';
import { GenomicGlossary } from '@/components/patients/GenomicGlossary';
import { GenomicProfileSection } from '@/components/patients/GenomicProfileSection';
import { HandoverExportPanel } from '@/components/patients/HandoverExportPanel';
import { MedicationsSection } from '@/components/patients/MedicationsSection';
import { PatientClinicalSections } from '@/components/patients/PatientClinicalSections';
import { type PatientExport, PatientExportMenu } from '@/components/patients/PatientExportMenu';
import { PatientLabOrdersSection } from '@/components/patients/PatientLabOrdersSection';
import { PatientOverdueFollowups } from '@/components/patients/PatientOverdueFollowups';
import { PatientTimeline } from '@/components/patients/PatientTimeline';
import { Disclosure } from '@/components/ui/Disclosure';
import { useGenomicProfile } from '@/hooks/useGenomicProfile';
import { useSectionFocus } from '@/hooks/useSectionFocus';
import type { DemographicsRead } from '@/lib/patientDemographics';
import { IDENTITY_TABLE } from '@/lib/patientIdentity';
import { type PatientTab, patientTarget, tabsFor, withTab } from '@/lib/patientTabs';
import { PATIENT_PAGE_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';

/**
 * Everything on the patient page below the identity (specs/066 5.1), in tabs. The address says which tab is open, so every link that names a section
 * still reaches it. A tab is made when it is first opened and then only hidden, so changing tab never loses a form someone is filling in. Each
 * section keeps the roles, and the hold while the identity is unknown (B-D3), that it had when the page was one column.
 */
export function PatientTabs({
  patient,
  read,
  version,
  onViewVersion,
  onSaved,
}: {
  patient: PatientDto;
  read: DemographicsRead | { kind: 'unknown' };
  version: number | undefined;
  onViewVersion: (version: number | undefined) => void;
  onSaved: () => void;
}) {
  const id = useId();
  const { roles } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const words = useWords(PATIENT_PAGE_WORDS);
  const identityWords = useWords(IDENTITY_TABLE);
  const held = read.kind === 'unknown';
  const clinician = roles.includes('clinician');
  const canReadClinical = roles.some((role) => CLINICAL_READ_ROLES.includes(role));
  const canReadResults = clinician || roles.includes('reviewer');
  const profile = useGenomicProfile(patient.id, canReadClinical);

  const tabs = tabsFor(roles);
  const target = patientTarget(location, tabs);
  const [visited, setVisited] = useState<readonly PatientTab[]>([target.tab]);
  if (!visited.includes(target.tab)) setVisited([...visited, target.tab]);
  useSectionFocus(target.section, location.key);

  // "Manage medications" opens for a link that names the medications it holds, and by itself when there is no list to show: a new patient's next
  // step is to record the first one, and a profile that cannot be read must not hide what is recorded. Null: neither has happened yet.
  const [manageOpen, setManageOpen] = useState<boolean | null>(target.section === 'medications-heading' ? true : null);
  if (manageOpen === null && (profile.failed || profile.read?.kind === 'unavailable' || (profile.read?.kind === 'loaded' && profile.read.profile.medications.length === 0)))
    setManageOpen(true);
  const [seenVisit, setSeenVisit] = useState(location.key);
  if (seenVisit !== location.key) {
    setSeenVisit(location.key);
    if (target.section === 'medications-heading') setManageOpen(true);
  }

  const [exporting, setExporting] = useState<PatientExport | null>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const closeExport = () => {
    setExporting(null);
    exportButton.current?.focus();
  };

  const tabButtons = useRef(new Map<PatientTab, HTMLButtonElement>());
  const labels: Record<PatientTab, string> = { medications: words.tabMedications, genes: words.tabGenes, lab: words.tabLab, history: words.tabHistory };
  // Choosing a tab replaces the address instead of adding to the history, so Back still leaves the patient.
  const choose = (tab: PatientTab) => void navigate({ search: withTab(location.search, tab) }, { replace: true });
  const onTabKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    choose(tabs[next]!);
    tabButtons.current.get(tabs[next]!)?.focus();
  };

  const medications = <MedicationsSection patientId={patient.id} canWrite={clinician && !held} onChanged={profile.refresh} />;
  const panels: Record<PatientTab, () => ReactNode> = {
    medications: () =>
      canReadClinical ? (
        <>
          <GenomicProfileSection patientId={patient.id} state={profile} visible={target.tab === 'medications'} showResults={canReadResults} />
          <Disclosure label={words.manageMedications} open={manageOpen === true} onToggle={() => setManageOpen(manageOpen !== true)}>
            <div className="max-w-3xl">{medications}</div>
          </Disclosure>
        </>
      ) : (
        <div className="max-w-3xl">{medications}</div>
      ),
    genes: () => <GenomicGenesSection state={profile} />,
    lab: () => (
      <div className="max-w-3xl">
        <PatientLabOrdersSection patientId={patient.id} canWrite={!held} />
      </div>
    ),
    history: () => (
      <>
        {/* It reads the patient and the demographics the page already loaded, never again itself. */}
        {canReadClinical && read.kind !== 'unknown' && (
          <div className="max-w-3xl">
            <PatientTimeline patient={patient} read={read} />
          </div>
        )}
        {/* Wider than the record around it, so a result's evidence can sit beside the result (specs/038 D7). */}
        {canReadResults && (held ? <p className="max-w-3xl text-sm text-muted-foreground">{identityWords.held}</p> : <PatientClinicalSections patientId={patient.id} />)}
        <div className="max-w-3xl">
          <DemographicsSection
            patientId={patient.id}
            read={read}
            version={version}
            canWrite={roles.some((role) => WRITER_ROLES.includes(role))}
            onViewVersion={onViewVersion}
            onSaved={onSaved}
          />
        </div>
      </>
    ),
  };

  return (
    <GenomicGlossary>
      <div className="flex flex-col gap-6">
        {canReadResults && !held && <PatientOverdueFollowups patientId={patient.id} />}
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border">
          <div role="tablist" aria-label={words.tabsLabel} className="flex flex-wrap">
            {tabs.map((tab, index) => {
              const selected = tab === target.tab;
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
                  onClick={() => choose(tab)}
                  onKeyDown={(event) => onTabKeyDown(index, event)}
                  className={`-mb-px min-h-control border-b-2 px-3 text-sm font-medium ${selected ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                >
                  {labels[tab]}
                </button>
              );
            })}
          </div>
          {profile.read?.kind === 'loaded' && !profile.failed && <PatientExportMenu buttonRef={exportButton} canHandover={canReadResults && !held} onChoose={setExporting} />}
        </div>
        {exporting === 'consult' && profile.read?.kind === 'loaded' && <GenomicConsultExportPanel profile={profile.read.profile} onClose={closeExport} />}
        {exporting === 'handover' && canReadResults && !held && <HandoverExportPanel patientId={patient.id} onClose={closeExport} />}
        {tabs.map((tab) => (
          <div key={tab} role="tabpanel" id={`${id}-panel-${tab}`} aria-labelledby={`${id}-tab-${tab}`} hidden={tab !== target.tab} className="flex flex-col gap-6">
            {visited.includes(tab) && panels[tab]()}
          </div>
        ))}
      </div>
    </GenomicGlossary>
  );
}
