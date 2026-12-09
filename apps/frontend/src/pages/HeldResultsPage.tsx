import { BackToHomeLink } from '@/components/layout/BackToHomeLink';
import { HeldResultsQueue } from '@/components/workspace/HeldResultsQueue';
import { usePageTitle } from '@/hooks/usePageTitle';

/** The clinic's held results as a page, opened from the worklist like the follow-ups page (specs/041 C2). */
export default function HeldResultsPage() {
  usePageTitle('Held results');
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h1 className="text-2xl font-semibold">Held results</h1>
        <BackToHomeLink />
      </div>
      <HeldResultsQueue />
    </div>
  );
}
