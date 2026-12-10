import { BackToHomeLink } from '@/components/layout/BackToHomeLink';
import { ReviewQueue } from '@/components/workspace/ReviewQueue';
import { usePageTitle } from '@/hooks/usePageTitle';
import { REVIEW_WORDS } from '@/lib/words/review';
import { useWords } from '@/lib/words/screens';

/** The production review surface (workflow item #4, spec 04): the reviewer's queue, one page with the capture, patient-link, finding and quarantine sections. */
export default function ReviewPage() {
  const words = useWords(REVIEW_WORDS);
  usePageTitle(words.title);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h1 className="text-2xl font-semibold">{words.heading}</h1>
        <BackToHomeLink />
      </div>
      <ReviewQueue />
    </div>
  );
}
