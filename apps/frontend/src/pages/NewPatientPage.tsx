import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EhrIntake } from '@/components/patients/EhrIntake';
import { BackToHomeLink } from '@/components/layout/BackToHomeLink';
import { Breadcrumb } from '@/components/layout/Breadcrumb';
import { PatientCreateForm } from '@/components/patients/PatientCreateForm';
import { InfoButton } from '@/components/ui/InfoButton';
import { usePageTitle } from '@/hooks/usePageTitle';

export default function NewPatientPage() {
  const [params] = useSearchParams();
  const fromEhr = params.get('source') === 'ehr';
  const title = fromEhr ? 'Import from EHR' : 'New patient';
  usePageTitle(title);
  // How-to text opens on demand; the synthetic-data notice always shows (specs/041 D7).
  const [about, setAbout] = useState(false);
  return (
    <div className="patient-intake flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <Breadcrumb trail={[{ to: '/patients', label: 'Patients' }]} current={title} />
        <BackToHomeLink />
      </div>
      {fromEhr ? (
        <EhrIntake />
      ) : (
        <>
          <div className="flex items-center gap-1">
            <h1 className="text-2xl font-semibold">New patient</h1>
            <InfoButton label="About a new patient" open={about} controls="new-patient-about" onToggle={() => setAbout((value) => !value)} />
          </div>
          {about && (
            <p id="new-patient-about" className="text-sm text-muted-foreground">
              Add the patient's information here. Medications and follow-up belong to the saved patient record.
            </p>
          )}
          <p className="text-sm text-muted-foreground">Synthetic data only.</p>
          <Link className="inline-flex min-h-control items-center self-start text-sm font-semibold text-primary underline" to="/patients/new?source=ehr">
            Import from EHR
          </Link>
          <PatientCreateForm />
        </>
      )}
    </div>
  );
}
