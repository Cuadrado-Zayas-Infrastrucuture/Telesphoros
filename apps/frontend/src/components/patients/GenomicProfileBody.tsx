import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { GenomicClassMatrix } from '@/components/patients/GenomicClassMatrix';
import { GenomicDrugCheck } from '@/components/patients/GenomicDrugCheck';
import { GenomicProfileNotices } from '@/components/patients/GenomicProfileNotices';
import { GenomicWhatIfSandbox } from '@/components/patients/GenomicWhatIfSandbox';
import { MedicineBrowser } from '@/components/patients/MedicineBrowser';
import { OtherResults } from '@/components/patients/OtherResults';
import { Disclosure } from '@/components/ui/Disclosure';
import { InfoButton } from '@/components/ui/InfoButton';
import { usePatientEvaluations } from '@/hooks/usePatientEvaluations';
import { useRecordedDecisions } from '@/hooks/useRecordedDecisions';
import { coverageLine, NOTICE_WORDS, PROFILE_WORDS, summaryLine, VIEW_WORDS } from '@/lib/genomicProfileWords';
import { useRecordingHeld } from '@/lib/patientIdentity';

/**
 * The loaded profile (specs/066 5.2): what it leaves out, the medicine list beside the one open medicine, a drug checked before it is prescribed,
 * and the class comparison and the sandbox, each one press away. Under the medications heading, one line always says what the medication check
 * covers, or that it is not running yet (spec 045 N3-D2), so a medicine with no notice never reads as "no interaction"; the ⓘ gives the full text.
 */
export function GenomicProfileBody({ profile, patientId, visible, showResults }: { profile: GenomicProfileDto; patientId: string; visible: boolean; showResults: boolean }) {
  const [about, setAbout] = useState(false);
  const [classesOpen, setClassesOpen] = useState(false);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  // The scenario a medicine or a drug check asked the sandbox to open with; the key remounts the sandbox, so the seed is fresh.
  const [sandbox, setSandbox] = useState<{ key: number; stop: string[]; add: string[] }>({ key: 0, stop: [], add: [] });
  const sandboxButton = useRef<HTMLButtonElement>(null);
  const held = useRecordingHeld();
  const reading = showResults && !held && visible;
  // One read, for the results on no row below and for which record keeps each decision.
  const stored = usePatientEvaluations(patientId, reading);
  const decisions = useRecordedDecisions(patientId, profile.medications, stored, reading);
  const openSandbox = (seed: { stop: string[]; add: string[] }) => {
    setSandbox((current) => ({ key: current.key + 1, ...seed }));
    setSandboxOpen(true);
    sandboxButton.current?.focus();
  };
  return (
    <div className="flex flex-col gap-4">
      <GenomicProfileNotices profile={profile} />
      <div className="flex flex-col gap-3">
        <div className="flex flex-col">
          <div className="flex items-center gap-1">
            <h3 id="genomic-medications-heading" className="text-sm font-semibold">
              {summaryLine(profile)}
            </h3>
            <InfoButton label={NOTICE_WORDS.aboutLabel} open={about} controls="genomic-medications-about" onToggle={() => setAbout((value) => !value)} />
          </div>
          {profile.medications.length === 0 && (
            <p className="text-sm">
              <Link to="#medications-heading" className="font-medium text-primary underline-offset-2 hover:underline">
                {PROFILE_WORDS.noMedicationsTask}
              </Link>
            </p>
          )}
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
        <MedicineBrowser
          visible={visible}
          profile={profile}
          decisions={decisions}
          canReview={showResults && !held}
          onSimulateStop={(rxcui) => openSandbox({ stop: [rxcui], add: [] })}
        >
          {showResults && <OtherResults profile={profile} read={stored} />}
        </MedicineBrowser>
      </div>
      <GenomicDrugCheck patientId={patientId} onTryAdding={(rxcui) => openSandbox({ stop: [], add: [rxcui] })} />
      <Disclosure label={VIEW_WORDS.classes} open={classesOpen} onToggle={() => setClassesOpen((value) => !value)}>
        <GenomicClassMatrix profile={profile} />
      </Disclosure>
      <Disclosure label={VIEW_WORDS.whatIf} open={sandboxOpen} onToggle={() => setSandboxOpen((value) => !value)} buttonRef={sandboxButton}>
        <GenomicWhatIfSandbox key={sandbox.key} profile={profile} patientId={patientId} initialStop={sandbox.stop} initialAdd={sandbox.add} />
      </Disclosure>
    </div>
  );
}
