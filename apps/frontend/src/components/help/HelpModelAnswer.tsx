import { Link } from 'react-router-dom';
import { HELP_SCREENS, type HelpArticle } from '@telesphoros/help-content';
import type { ModelAnswer } from '@/lib/assistantModel';
import { HELP_WORDS, helpFoot } from '@/lib/helpWords';

/** The app path a released answer's link names, or null for a screen it cannot link to (a path with a parameter, or one this build lacks). */
function pathOf(screen: string): string | null {
  const path = (HELP_SCREENS as Readonly<Record<string, string>>)[screen];
  return path && !path.includes(':') ? path : null;
}

/**
 * Spec 053 slice C4c (help-lane.md FR-H6): a released model answer. Its sentences as the lane released them, then the screens the cited articles
 * link to and the cited articles themselves with their signed line. The links and the list come from the articles, by code, never from the model.
 */
export function HelpModelAnswer({ answer, articles, id }: { answer: ModelAnswer; articles: readonly HelpArticle[]; id: string }) {
  const cited = answer.cited.flatMap((articleId) => articles.filter((article) => article.id === articleId));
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
          {cited.map((article) => (
            <li key={article.id}>
              <span className="font-medium">{article.title}</span> <span className="text-muted-foreground">{helpFoot(article)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
