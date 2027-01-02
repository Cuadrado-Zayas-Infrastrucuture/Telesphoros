import { Link } from 'react-router-dom';
import { FileInput, UserPlus } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { WRITER_ROLES } from '@/auth/roles';
import { PatientRoster } from '@/components/patients/PatientRoster';
import { Button } from '@/components/ui/Button';
import { usePageTitle } from '@/hooks/usePageTitle';

/** Specs/034 D2: the sidebar's Patients destination. The list that used to sit in the panel, with Add patient for writer roles. */
export default function PatientsPage() {
  usePageTitle('Patients');
  const { roles } = useAuth();
  const canAdd = roles.some((role) => WRITER_ROLES.includes(role));
  return (
    <div className="reports-workspace patient-list-page flex max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl leading-tight tracking-tight">Patients</h1>
          <p className="mt-1 text-sm text-pretty text-muted-foreground">Synthetic data only. Newest first.</p>
        </div>
        {canAdd && (
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button asChild size="sm" className="grow">
              <Link to="/patients/new?source=ehr">
                <FileInput aria-hidden="true" className="size-4" />
                Import from EHR
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="grow">
              <Link to="/patients/new">
                <UserPlus aria-hidden="true" className="size-4 shrink-0" />
                Add patient
              </Link>
            </Button>
          </div>
        )}
      </div>
      <PatientRoster />
    </div>
  );
}
