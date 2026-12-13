import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { DispositionsSection } from '@/components/operations/DispositionsSection';
import { KnowledgeSection } from '@/components/operations/KnowledgeSection';
import { LedgerSection } from '@/components/operations/LedgerSection';
import { MedicationListReviewSection } from '@/components/operations/MedicationListReviewSection';
import { ReviewQueueSection } from '@/components/operations/ReviewQueueSection';
import { usePageTitle } from '@/hooks/usePageTitle';

/**
 * The operations overview (workflow item #12): the organization's queues, dispositions, knowledge set, ledger verification
 * and medication-list review cadence, for its administrators. Counts and states only; nothing clinical, and no patient
 * labels. Each section reads on its own and fails on its own.
 */
export default function OperationsPage() {
  usePageTitle('Operations');
  const { apiFetch } = useAuth();

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl leading-tight tracking-tight">Operations</h1>
        <p className="text-pretty text-muted-foreground">
          Your organization&apos;s queues and checks, in counts and states only. For activity and storage, see{' '}
          <Link to="/usage" className="underline">
            Usage
          </Link>
          .
        </p>
      </div>
      <ReviewQueueSection apiFetch={apiFetch} />
      <DispositionsSection apiFetch={apiFetch} />
      <KnowledgeSection apiFetch={apiFetch} />
      <LedgerSection apiFetch={apiFetch} />
      <MedicationListReviewSection apiFetch={apiFetch} />
    </div>
  );
}
