import { type ReactNode, useId, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { PatientDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { CLINICAL_READ_ROLES, WRITER_ROLES } from '@/auth/roles';
import { DemographicsSection } from '@/components/patients/DemographicsSection';
import { GenomicConsultExportPanel } from '@/components/patients/GenomicConsultExportPanel';
import { GenomicGenesSection } from '@/components/patients/GenomicGenesSection';
import { GenomicGlossary } from '@/components/patients/GenomicGlossary';
import { GenomicProfileSection } from '@/components/patients/GenomicProfileSection';
import { HandoverExportPanel } from '@/components/patients/HandoverExportPanel';
import { MergedMedications } from './MergedMedications';
import { MedicationsSection } from '@/components/patients/MedicationsSection';
import { PatientClinicalSections } from '@/components/patients/PatientClinicalSections';
import { type PatientExport, PatientExportMenu } from '@/components/patients/PatientExportMenu';
import { PatientLabOrdersSection } from '@/components/patients/PatientLabOrdersSection';
import { PatientNavigation } from '@/components/patients/PatientNavigation';
import { PatientOverdueFollowups } from '@/components/patients/PatientOverdueFollowups';
import { PatientTimeline } from '@/components/patients/PatientTimeline';
import { Button } from '@/components/ui/Button';
import { Disclosure } from '@/components/ui/Disclosure';
import { useElementWidth } from '@/hooks/useElementWidth';
import { useGenomicProfile } from '@/hooks/useGenomicProfile';
import { useSectionFocus } from '@/hooks/useSectionFocus';
import type { DemographicsRead } from '@/lib/patientDemographics';
import { IDENTITY_TABLE } from '@/lib/patientIdentity';
import { PATIENT_RAIL_MIN_WIDTH, type PatientTab, patientTarget, tabsFor, withTab } from '@/lib/patientTabs';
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
  children,
}: {
  children: ReactNode;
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

  const [workspace, width] = useElementWidth<HTMLDivElement>();
  // Measure the chart itself: the global sidebar can be dragged wider or collapsed.
  const wide = width >= PATIENT_RAIL_MIN_WIDTH;
  // A tab chosen from the sticky rail should start at the top of the chart. Back still leaves this patient.
  const choose = (tab: PatientTab) => {
    if (workspace.current && workspace.current.getBoundingClientRect().top < 0) workspace.current.scrollIntoView({ block: 'start' });
    void navigate({ search: withTab(location.search, tab) }, { replace: true });
  };
  const profileReady = profile.read?.kind === 'loaded' && !profile.failed;

  const medications = <MedicationsSection patientId={patient.id} canWrite={clinician && !held} onChanged={profile.refresh} />;
  const panels: Record<PatientTab, () => ReactNode> = {
    medications: () =>
      canReadClinical ? (
        <>
          {target.tab === 'medications' && <MergedMedications key={patient.id} patientId={patient.id} />}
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-divider bg-panel p-3 sm:px-4">
        {children}
        {profileReady && (
          <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {!held && (
              <Button variant="outline" size="sm" className="grow border-divider text-primary sm:grow-0" asChild>
                <Link replace to={{ search: withTab(location.search, 'medications'), hash: '#genomic-check-heading' }}>
                  <Search aria-hidden="true" className="size-4" />
                  {words.checkMedicine}
                </Link>
              </Button>
            )}
            <PatientExportMenu buttonRef={exportButton} canHandover={canReadResults && !held} onChoose={setExporting} />
          </div>
        )}
      </div>
      {canReadResults && !held && <PatientOverdueFollowups patientId={patient.id} />}
      <div ref={workspace} className={wide ? 'flex items-start gap-4' : 'flex flex-col gap-2'}>
        <PatientNavigation onChoose={choose} id={id} tabs={tabs} active={target.tab} wide={wide} held={held} canReadResults={canReadResults} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {exporting === 'consult' && profile.read?.kind === 'loaded' && <GenomicConsultExportPanel profile={profile.read.profile} onClose={closeExport} />}
          {exporting === 'handover' && canReadResults && !held && <HandoverExportPanel patientId={patient.id} onClose={closeExport} />}
          {tabs.map((tab) => (
            <div key={tab} role="tabpanel" id={`${id}-panel-${tab}`} aria-labelledby={`${id}-tab-${tab}`} hidden={tab !== target.tab} className="flex flex-col gap-4">
              {visited.includes(tab) && panels[tab]()}
            </div>
          ))}
        </div>
      </div>
    </GenomicGlossary>
  );
}
