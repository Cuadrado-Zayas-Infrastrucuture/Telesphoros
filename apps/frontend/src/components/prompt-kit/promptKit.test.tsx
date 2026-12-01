import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { MessageContent } from './MessageContent';
import { PromptInput } from './PromptInput';
import { PromptInputTextarea } from './PromptInputTextarea';
import { PromptSuggestion } from './PromptSuggestion';

// Spec 053 slice C1b: the pieces of Prompt Kit brought back for the AI assistance page (README.md), each held to what the page relies on.
function Composer({ onSubmit }: { onSubmit: (text: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <PromptInput label="Your question" value={value} onValueChange={setValue} onSubmit={() => onSubmit(value)}>
      <PromptInputTextarea aria-label="Question" />
      <button type="submit">Send</button>
    </PromptInput>
  );
}

describe('the Prompt Kit pieces of AI assistance (spec 053 C1b)', () => {
  it('names its form, sends on Enter, keeps Shift+Enter for a new line, and never sends blank text', async () => {
    const submit = vi.fn();
    render(<Composer onSubmit={submit} />);
    expect(screen.getByRole('form', { name: 'Your question' })).toBeInTheDocument();
    const box = screen.getByRole('textbox', { name: 'Question' });
    fireEvent.keyDown(box, { key: 'Enter' });
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(submit).not.toHaveBeenCalled();
    await userEvent.type(box, 'held{Shift>}{Enter}{/Shift}result');
    expect(box).toHaveValue('held\nresult');
    expect(submit).not.toHaveBeenCalled();
    await userEvent.type(box, '{Enter}');
    expect(submit).toHaveBeenCalledWith('held\nresult');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it('does not send while an answer is loading, or when disabled', () => {
    const submit = vi.fn();
    const { rerender } = render(
      <PromptInput label="Your question" value="held result" onSubmit={submit} isLoading>
        <PromptInputTextarea aria-label="Question" />
      </PromptInput>,
    );
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Question' }), { key: 'Enter' });
    rerender(
      <PromptInput label="Your question" value="held result" onSubmit={submit} disabled>
        <PromptInputTextarea aria-label="Question" />
      </PromptInput>,
    );
    expect(screen.getByRole('textbox', { name: 'Question' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Question' }), { key: 'Enter' });
    expect(submit).not.toHaveBeenCalled();
  });

  it('a suggestion is a button carrying its words and the caller’s class, and a message keeps its text as written', async () => {
    const choose = vi.fn();
    render(
      <>
        <PromptSuggestion type="button" className="w-full" onClick={choose}>
          What does a held result mean?
        </PromptSuggestion>
        <MessageContent>{'two\nlines'}</MessageContent>
      </>,
    );
    const suggestion = screen.getByRole('button', { name: 'What does a held result mean?' });
    expect(suggestion).toHaveClass('w-full');
    await userEvent.click(suggestion);
    expect(choose).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/two\s+lines/)).toHaveClass('whitespace-pre-wrap');
  });
});
