/**
 * In-tab event channel so the Command Bar (and later contextual Help triggers) can open the Help drawer directly to a specific article
 * without lifting HelpPanel into the initial entry bundle. Nothing leaves the page.
 */
const target = new EventTarget();
const OPEN_HELP = 'telesphoros:open-help';

export function requestOpenHelp(articleId?: string): void {
  target.dispatchEvent(new CustomEvent<{ articleId?: string }>(OPEN_HELP, { detail: { articleId } }));
}

export function onOpenHelp(listener: (articleId?: string) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<{ articleId?: string }>).detail?.articleId);
  target.addEventListener(OPEN_HELP, handler);
  return () => target.removeEventListener(OPEN_HELP, handler);
}
