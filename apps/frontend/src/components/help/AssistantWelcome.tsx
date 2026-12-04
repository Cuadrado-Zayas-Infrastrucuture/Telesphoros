import type { ReactNode } from 'react';
import mascot from '@/assets/telesphoros-mascot.png';
import { HELP_WORDS } from '@/lib/helpWords';

/**
 * Spec 053 slice C1c: AI assistance before anything is asked, drawn as the home chat's welcome was (specs/024, 041 D6, 043 D3 and D6;
 * `workspace/ConversationWelcome.tsx` before spec 052 RC1b): the mascot, a greeting, the centred heading whose last word takes the signal
 * colour, the short line under it, then what can be asked. The heading is the page's only level 1 heading.
 */
export function AssistantWelcome({ preferredName, children }: { preferredName: string | null | undefined; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col justify-center py-6">
      <img className="one-screen-mascot mascot-plate" src={mascot} width="162" height="192" loading="eager" alt="Telesphoros mascot in a teal cloak" />
      <p className="mb-2 text-center text-sm break-words text-muted-foreground">{HELP_WORDS.welcome(preferredName)}</p>
      {/* The heading's last word takes the signal colour, as the landing page's headline does (specs/043 D6): decoration, never a status. */}
      <h1 className="mb-3 text-center font-heading text-3xl font-medium">
        {HELP_WORDS.titleLead} <span className="text-signal">{HELP_WORDS.titleSignal}</span>
      </h1>
      <span aria-hidden="true" className="one-screen-signal-rule" />
      <p className="mb-6 text-center text-sm text-muted-foreground">{HELP_WORDS.intro}</p>
      {children}
    </div>
  );
}
