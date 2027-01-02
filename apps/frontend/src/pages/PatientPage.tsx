import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { PatientDto } from '@telesphoros/shared-types';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { BackToHomeLink } from '@/components/layout/BackToHomeLink';
import { Breadcrumb } from '@/components/layout/Breadcrumb';
import { IdentityUnknown } from '@/components/patients/IdentityUnknown';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { useElementWidth } from '@/hooks/useElementWidth';
import { PATIENT_RAIL_MIN_WIDTH, tabsFor } from '@/lib/patientTabs';
import { usePageTitle } from '@/hooks/usePageTitle';
import { when } from '@/lib/formatWhen';
import { SubmitError } from '@/lib/api';
import { getDemographics, getPatient, type DemographicsRead } from '@/lib/patientDemographics';
import { failsThePage, RecordingHeldContext } from '@/lib/patientIdentity';
import { PATIENT_PAGE_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';
import { PatientBanner } from '@/components/patients/PatientBanner';
import { PatientNavigationSkeleton } from '@/components/patients/PatientNavigation';
import { PatientTabs } from '@/components/patients/PatientTabs';
import { PatientLabelContext } from '@/lib/patientLabel';

/** What the page knows about one patient's identity. `unknown`: it could not be read now (docs/design/plans/patient-page-identity-outage.md). */
type Identity = { patientId: string; read: DemographicsRead | { kind: 'unknown' } };

/**
 * Spec 025 T303 (PD-5): one patient's page. Its demographics as recorded now, every earlier version (readable, never overwritten), and for clinicians a
 * form that records a correction as a new version. The page title and the URL carry the synthetic label and the patient id only, never a name or a date
 * of birth; the values exist only in this page's state. Everything below the identity is in tabs (`PatientTabs`, specs/066 section 5).
 *
 * The patient and its identity are read separately. A failed patient read, and a demographics refusal about this patient (403, 404), stand for the
 * whole page. Any other failure of the identity read leaves the page up with a warning in the banner's place, and holds everything that records
 * something for this patient until the identity is read (B-D1 to B-D3).
 */
export default function PatientPage() {
  const { id = '' } = useParams();
  const { apiFetch } = useAuth();
  const [patient, setPatient] = useState<PatientDto | null>(null);
  // Tagged with the patient it is about, so an answer about one chart is never shown on another while the next one's read is in flight.
  const [identity, setIdentity] = useState<Identity | null>(null);
  // The current version as last read, for the banner: it stays while an earlier version is being viewed.
  const [current, setCurrent] = useState<{ patientId: string; value: Extract<DemographicsRead, { kind: 'found' }>['value'] } | null>(null);
  const [version, setVersion] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [identityAttempt, setIdentityAttempt] = useState(0);
  const pageWords = useWords(PATIENT_PAGE_WORDS);
  // A version number or an error belongs to one patient. Opening another chart (the same page, a new id) starts it at its current record, with its
  // identity banner, and drops the previous patient's error; it is reset here, during render, so the reads below never run with the old values.
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    setVersion(undefined);
    setError(null);
  }
  usePageTitle(patient ? pageWords.titleWithLabel(patient.label) : pageWords.title);

  useEffect(() => {
    const controller = new AbortController();
    getPatient(apiFetch, id, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setPatient(loaded);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || caught instanceof SessionEndedError) return;
        setError(caught instanceof SubmitError ? caught.message : pageWords.loadFailed);
      });
    return () => controller.abort();
  }, [apiFetch, id, attempt, pageWords.loadFailed]);

  useEffect(() => {
    const controller = new AbortController();
    getDemographics(apiFetch, id, version, controller.signal)
      .then((read) => {
        if (controller.signal.aborted) return;
        setIdentity({ patientId: id, read });
        if (version === undefined) setCurrent(read.kind === 'found' ? { patientId: id, value: read.value } : null);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || caught instanceof SessionEndedError) return;
        if (failsThePage(caught)) setError(caught.message);
        else setIdentity({ patientId: id, read: { kind: 'unknown' } });
      });
    return () => controller.abort();
  }, [apiFetch, id, version, attempt, identityAttempt]);

  const reload = useCallback(() => {
    setError(null);
    setVersion(undefined);
    setAttempt((n) => n + 1);
  }, []);
  const view = useCallback((next: number | undefined) => {
    setError(null);
    setVersion(next);
  }, []);
  // Reads the identity again, and only it: what the page already shows stays as it is.
  const retryIdentity = useCallback(() => setIdentityAttempt((n) => n + 1), []);

  if (error) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h1 className="text-3xl font-semibold">{pageWords.heading}</h1>
        <p role="alert" className="text-destructive">
          {error}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          >
            {pageWords.retry}
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to="/patients">{pageWords.backToPatients}</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to="/workspace">{pageWords.backToHome}</Link>
          </Button>
        </div>
      </div>
    );
  }
  if (!patient || patient.id !== id || !identity || identity.patientId !== id) {
    return <PatientLoading />;
  }

  const read = identity.read;
  // B-D3: while the identity is unknown, nothing that records something for this patient is offered.
  const held = read.kind === 'unknown';
  return (
    <PatientLabelContext.Provider value={patient.label}>
      <RecordingHeldContext.Provider value={held}>
        <div className="patient-workspace flex max-w-7xl flex-col gap-2">
          <PatientNotice createdAt={patient.createdAt} />
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <Breadcrumb trail={[{ to: '/patients', label: pageWords.patientsBreadcrumb }]} current={patient.label} />
            <BackToHomeLink />
          </div>
          <PatientTabs key={id} patient={patient} read={read} version={version} onViewVersion={view} onSaved={reload}>
            {/* An earlier version in History never replaces the current identity. */}
            <PatientBanner label={patient.label} value={!held && current?.patientId === id ? current.value : undefined} />
            {held && <IdentityUnknown label={patient.label} onRetry={retryIdentity} />}
          </PatientTabs>
        </div>
      </RecordingHeldContext.Provider>
    </PatientLabelContext.Provider>
  );
}

function PatientNotice({ createdAt }: { createdAt?: string }) {
  const pageWords = useWords(PATIENT_PAGE_WORDS);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-divider pb-2 text-sm">
      <p role="status" className="text-warning">
        <strong>{pageWords.syntheticBannerLead}</strong> {pageWords.syntheticBannerRest}
      </p>
      {createdAt ? <p className="text-muted-foreground">{pageWords.syntheticAdded(when(createdAt))}</p> : <Skeleton className="h-5 w-76 max-w-full" />}
    </div>
  );
}

function PatientLoading() {
  const { roles } = useAuth();
  const [workspace, width] = useElementWidth<HTMLDivElement>();
  const wide = width >= PATIENT_RAIL_MIN_WIDTH;
  const pageWords = useWords(PATIENT_PAGE_WORDS);
  return (
    <div className="patient-workspace flex max-w-7xl flex-col gap-2" aria-busy="true">
      <p className="sr-only" role="status">
        {pageWords.loading}
      </p>
      <PatientNotice />
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <div className="flex flex-wrap items-center gap-x-2">
          <div className="flex h-control items-center">
            <Skeleton className="h-4 w-16" />
          </div>
          <Skeleton className="h-5 w-80 max-w-full" />
        </div>
        <Skeleton className="h-control w-32" />
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-divider bg-panel p-3 sm:px-4">
        <div className="flex h-14 items-center sm:h-7">
          <Skeleton className="h-6 w-full max-w-md" />
        </div>
        <div className="flex flex-col gap-2 border-l-2 border-divider pl-3">
          <div className="flex h-25 flex-col justify-around sm:h-10">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full sm:hidden" />
            <Skeleton className="h-4 w-full sm:hidden" />
            <Skeleton className="h-4 w-full sm:hidden" />
            <Skeleton className="h-4 w-2/3" />
          </div>
          <Skeleton className="h-control w-16" />
        </div>
      </div>
      <div ref={workspace} className={wide ? 'flex items-start gap-4' : 'flex flex-col gap-2'}>
        <PatientNavigationSkeleton tabs={tabsFor(roles)} wide={wide} />
        <div className="flex flex-1 flex-wrap items-center justify-between gap-2 rounded-xl border border-divider px-3 py-1">
          <Skeleton className="h-4 w-full max-w-80" />
          <Skeleton className="h-12 w-40" />
        </div>
      </div>
    </div>
  );
}
