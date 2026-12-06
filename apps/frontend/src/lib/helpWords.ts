import type { HelpArticle } from '@telesphoros/help-content';
import { glossaryFoot } from './genomicProfileWords';

/**
 * AI assistance's own fixed words (spec 051 slice H2; spec 053 slice C1, the conversation; slice C1b, Help renamed "AI assistance" and made a
 * page, AI-D1, AI-D2). The articles and the refusal sentence are in packages/help-content, to be signed.
 */
export const HELP_WORDS = {
  button: 'AI assistance',
  title: 'AI assistance',
  intro: 'Ask how something in Telesphoros works. Answers come from the help articles; questions about a patient are not answered here.',
  /** Slice C1c: the welcome's heading, `title` split so its last word takes the signal colour (specs/043 D6). Together they read as `title`. */
  titleLead: 'AI',
  titleSignal: 'assistance',
  /** Slice C1c: the home chat's greeting (specs/024), with the person's preferred name when there is one. */
  welcome: (preferredName: string | null | undefined) => (preferredName ? `Welcome, ${preferredName}.` : 'Welcome.'),
  intro: 'Ask how something in Telesphoros works. Answers come from the reviewed help articles; questions about a patient are not answered here.',
  ask: 'Ask AI assistance',
  composer: 'Your question',
  send: 'Send',
  conversation: 'Conversation with AI assistance',
  you: 'You',
  helpSays: 'AI assistance',
  /**
   * On every answer this slice gives (AI-D2, R4). It says where the answer came from; whether an article was reviewed is said only by the
   * article's own foot, its signers or "Draft" (AI-D2 as amended on 2026-12-05). C4 adds "Written by an assistant from the articles below." for
   * a model's released answer only.
   */
  source: 'From the help articles',
  /** Spec 053 C4c: while the server's help lane writes (C4-D3: one answer, after a wait). */
  writing: 'Writing an answer…',
  citedArticles: 'From these articles',
  from: 'From',
  alsoInHelp: 'Also in the help articles',
  limit: 'Earlier messages are removed after 20.',
  forThisPage: 'For this page',
  /** Slice C1c: under the first rows for the page, to show the rest (plan-slice-c1c.md sections 7 and 8). */
  moreForThisPage: 'More for this page',
  nothingForThisPage: 'No article is written for this page yet. Ask a question below to search them all.',
  weak: 'No article answers that exactly. These are the closest:',
  tryOther: 'Try other words, for example "held result" or "add a patient".',
  word: 'Word',
  patientResults: "Open this patient's results",
  /** Shown only if the refusal sentence is missing from the content, which its test forbids for English. */
  refusalFallback: 'AI assistance does not answer questions about a patient.',
  clear: 'Clear conversation',
  learnWhy: 'Learn why',
  readMoreInHelp: 'Read more in AI assistance',
  askHelpAboutThis: 'Ask AI assistance about this',
  englishFallbackNote: 'Spanish help articles are not yet published; showing English.',
  backToHome: 'Back to home',
  backTo: (page: string) => `Back to ${page}`,
} as const;

/** The foot of an article: who signed it and when, or that it is a draft, in the glossary's own words (spec 051 H-D1, spec 044 B2-D2). */
export function helpFoot(item: Pick<HelpArticle, 'status' | 'signedBy'>): string {
  return glossaryFoot(item);
}
