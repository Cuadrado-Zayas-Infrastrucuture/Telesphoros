import { Link } from 'react-router-dom';
import { HELP_SCREENS, type GlossaryEntry, type HelpArticle } from '@telesphoros/help-content';
import { GLOSSARY_CITATION_PREFIX, type ModelAnswer } from '@/lib/assistantModel';
import { glossaryFoot } from '@/lib/genomicProfileWords';
import { HELP_WORDS, helpFoot } from '@/lib/helpWords';

/** The app path a released answer's link names, or null for a screen it cannot link to (a path with a parameter, or one this build lacks). */
function pathOf(screen: string): string | null {
  const path = (HELP_SCREENS as Readonly<Record<string, string>>)[screen];
  return path && !path.includes(':') ? path : null;
}

/** What a released answer cites, as the page lists it: an article by its title, or a glossary entry by its term (C4a5-D1), with its signed line. */
interface CitedSource {
  key: string;
  name: string;
  foot: string;
}
function citedSources(cited: readonly string[], articles: readonly HelpArticle[], glossary: readonly GlossaryEntry[]): CitedSource[] {
  return cited.flatMap((citedId) => {
    const article = articles.find((item) => item.id === citedId);
    if (article) return [{ key: citedId, name: article.title, foot: helpFoot(article) }];
    const entry = glossary.find((item) => `${GLOSSARY_CITATION_PREFIX}${item.id}` === citedId);
    return entry ? [{ key: citedId, name: entry.term, foot: glossaryFoot(entry) }] : [];
  });
}

/**
 * Spec 053 slice C4c (help-lane.md FR-H6): a released model answer. Its sentences as the lane released them, then the screens the cited articles
 * link to and the cited articles and glossary entries themselves with their signed line. The links and the list come from the articles and the
 * glossary, by code, never from the model.
 */
export function HelpModelAnswer({ answer, articles, glossary, id }: { answer: ModelAnswer; articles: readonly HelpArticle[]; glossary: readonly GlossaryEntry[]; id: string }) {
  const cited = citedSources(answer.cited, articles, glossary);
  const links = answer.links.flatMap((link) => {
    const path = pathOf(link.screen);
    return path ? [{ path, label: link.label }] : [];
  });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        {answer.sentences.map((sentence, index) => (
          <p key={`${id}-sentence-${index}`}>{sentence}</p>
        ))}
      </div>
      {links.length > 0 && (
        <ul className="flex flex-wrap gap-x-4">
          {links.map((link) => (
            <li key={`${link.path}-${link.label}`}>
              <Link to={link.path} className="inline-flex min-h-control items-center font-medium underline underline-offset-2">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <section aria-labelledby={`${id}-cited`} className="flex flex-col gap-1">
        <h3 id={`${id}-cited`} className="text-sm font-medium">
          {HELP_WORDS.citedArticles}
        </h3>
        <ul className="flex flex-col gap-1 text-sm">
          {cited.map((source) => (
            <li key={source.key}>
              <span className="font-medium">{source.name}</span> <span className="text-muted-foreground">{source.foot}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
