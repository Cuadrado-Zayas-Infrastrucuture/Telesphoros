import { articlesFor, GLOSSARY_EN, HELP_EN, HELP_ES, HELP_SCREENS, type GlossaryEntry, type HelpArticle, type HelpCorpus, type HelpScreen } from '@telesphoros/help-content';
import type { Role } from '@telesphoros/shared-types';
import type { AppLanguage } from '@/lib/appLanguage';
import { HELP_WORDS } from '@/lib/helpWords';

export interface ResolvedHelpCorpus {
  corpus: HelpCorpus;
  refusal: string;
  refusalLanguage: AppLanguage;
  articleLanguage: (articleId: string) => AppLanguage;
  glossaryLanguage: (entryId: string) => AppLanguage;
  showingEnglishFallback: boolean;
}

/**
 * Resolves the Help articles, glossary, and refusal sentence for the active app language (spec 050 + Slice 3).
 * When `language === 'es'`, founder-authored Spanish articles in `HELP_ES` take precedence by id; any article not yet authored in Spanish
 * falls back cleanly to `HELP_EN` and is reported as `'en'` so the UI can mark it `lang="en"` for screen readers.
 */
export function helpCorpusFor(language: AppLanguage): ResolvedHelpCorpus {
  if (language === 'en') {
    return {
      corpus: { articles: HELP_EN.articles, glossary: GLOSSARY_EN },
      refusal: HELP_EN.refusal?.body ?? HELP_WORDS.refusalFallback,
      refusalLanguage: 'en',
      articleLanguage: () => 'en',
      glossaryLanguage: () => 'en',
      showingEnglishFallback: false,
    };
  }

  const spanishById = new Map<string, HelpArticle>(HELP_ES.articles.map((article) => [article.id, article]));
  const articles = HELP_EN.articles.map((english) => spanishById.get(english.id) ?? english);
  const spanishIds = new Set(spanishById.keys());
  const hasSpanishRefusal = HELP_ES.refusal !== null;

  return {
    corpus: { articles, glossary: GLOSSARY_EN },
    refusal: HELP_ES.refusal?.body ?? HELP_EN.refusal?.body ?? HELP_WORDS.refusalFallback,
    refusalLanguage: hasSpanishRefusal ? 'es' : 'en',
    articleLanguage: (articleId) => (spanishIds.has(articleId) ? 'es' : 'en'),
    glossaryLanguage: () => 'en',
    showingEnglishFallback: spanishIds.size < HELP_EN.articles.length,
  };
}

/**
 * Resolves glossary entries for the active app language. Ready for founder-authored Spanish glossary entries once published; until then
 * falls back cleanly to `GLOSSARY_EN` with `'en'` language metadata.
 */
export function glossaryFor(language: AppLanguage): { entries: readonly GlossaryEntry[]; contentLang: AppLanguage | undefined } {
  return {
    entries: GLOSSARY_EN,
    contentLang: language === 'es' ? 'en' : undefined,
  };
}

const EVERY_SCREEN = Object.keys(HELP_SCREENS) as HelpScreen[];
const onEveryScreen = (article: HelpArticle) => EVERY_SCREEN.every((screen) => article.screens.includes(screen));

/**
 * The articles AI assistance lists for the page a person came from (slice C1c, plan section 7): those written for that page first, then those
 * on every page, each group in the file's order. Only the first few show before "More for this page", so a page's own articles must lead.
 */
export function articlesForPage(articles: readonly HelpArticle[], screen: HelpScreen | null, roles: readonly Role[]): HelpArticle[] {
  const forScreen = articlesFor(articles, screen, roles);
  return [...forScreen.filter((article) => !onEveryScreen(article)), ...forScreen.filter(onEveryScreen)];
}

/** Maps a glossary entry id to its closest Help article id when handing off from the Glossary drawer to Help. */
export function relatedHelpArticleForGlossary(entryId: string): string | undefined {
  if (entryId === 'held') return 'held-results';
  if (entryId === 'phenoconversion') return 'phenoconversion-notice';
  if (entryId === 'guidance-to-review' || entryId === 'no-guideline-loaded' || entryId === 'no-recommendation' || entryId === 'not-tested') {
    return 'the-genomic-profile';
  }
  return 'words-used-here';
}

interface PromptSpec {
  prompt: string;
  roles: 'all' | readonly Role[];
}

const SCREEN_PROMPTS: Readonly<Record<HelpScreen, readonly PromptSpec[]>> = {
  patient: [
    { prompt: 'What does a held result mean?', roles: ['reader', 'clinician', 'reviewer'] },
    { prompt: 'How does phenoconversion work?', roles: ['reader', 'clinician', 'reviewer'] },
    { prompt: 'How do I check a drug before prescribing?', roles: ['reader', 'clinician', 'reviewer'] },
  ],
  worklist: [
    { prompt: 'What does a held result mean?', roles: ['reader', 'clinician', 'reviewer'] },
    { prompt: 'How do I attach a report?', roles: ['clinician'] },
    { prompt: 'How do follow-ups work?', roles: ['clinician', 'reviewer'] },
  ],
  patients: [
    { prompt: 'How do I find or add a patient?', roles: ['reader', 'clinician', 'reviewer'] },
    { prompt: 'What can each role do?', roles: 'all' },
  ],
  'new-patient': [
    { prompt: 'How do I find or add a patient?', roles: ['reader', 'clinician', 'reviewer'] },
    { prompt: 'Why is this synthetic data only?', roles: 'all' },
  ],
  reports: [
    { prompt: 'How do I attach a report?', roles: ['clinician'] },
    { prompt: 'What can each role do?', roles: 'all' },
  ],
  upload: [
    { prompt: 'How do I attach a report?', roles: ['clinician'] },
    { prompt: 'Why is this synthetic data only?', roles: 'all' },
  ],
  'follow-ups': [
    { prompt: 'How do follow-ups work?', roles: ['clinician', 'reviewer'] },
    { prompt: 'What can each role do?', roles: 'all' },
  ],
  usage: [
    { prompt: 'What does the usage page count?', roles: ['admin'] },
    { prompt: 'What can each role do?', roles: 'all' },
  ],
  settings: [
    { prompt: 'How do my settings work?', roles: 'all' },
    { prompt: 'What can AI assistance answer?', roles: 'all' },
  ],
};

const FALLBACK_PROMPTS: readonly PromptSpec[] = [
  { prompt: 'What can AI assistance answer?', roles: 'all' },
  { prompt: 'What can each role do?', roles: 'all' },
];

/**
 * Returns 2–3 starter questions tailored to the current screen and caller roles (Slice 3).
 * Never surfaces clinical prompts to an admin or write/follow-up prompts to a reader.
 */
export function helpPromptsFor(screen: HelpScreen | null, roles: readonly Role[]): string[] {
  const candidates = screen ? SCREEN_PROMPTS[screen] : FALLBACK_PROMPTS;
  const visible = candidates.filter((item) => item.roles === 'all' || item.roles.some((role) => roles.includes(role))).map((item) => item.prompt);
  if (visible.length >= 2) return visible.slice(0, 3);
  const combined = [...visible];
  for (const fallback of FALLBACK_PROMPTS) {
    if (!combined.includes(fallback.prompt)) combined.push(fallback.prompt);
  }
  return combined.slice(0, 3);
}
