import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { HELP_WORDS } from '@/lib/helpWords';
import { AssistantForThisPage } from './AssistantForThisPage';

// Spec 053 slice C1c section 8. The page always has questions to list, as `helpPromptsFor` falls back to two that every page has, so the
// sentence for an empty list is reached only here.
it('says so when there is nothing to list, with no list and no "More for this page"', () => {
  render(<AssistantForThisPage questions={[]} hits={[]} onAsk={vi.fn()} onOpen={vi.fn()} />);
  expect(screen.getByRole('region', { name: HELP_WORDS.forThisPage })).toHaveTextContent(HELP_WORDS.nothingForThisPage);
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
