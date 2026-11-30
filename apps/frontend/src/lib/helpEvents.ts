const helpChannel = new EventTarget();
const OPEN_HELP_EVENT = 'telesphoros:open-help';

/**
 * Request that the signed-in Help drawer open, optionally jumping directly to a specific Help article id.
 * In-tab EventTarget only: writes nothing to storage, URL, or network.
 */
export function requestOpenHelp(articleId?: string): void {
  helpChannel.dispatchEvent(new CustomEvent<string | undefined>(OPEN_HELP_EVENT, { detail: articleId }));
}

export function onOpenHelp(listener: (articleId?: string) => void): () => void {
  const handler = (event: Event) => {
    listener((event as CustomEvent<string | undefined>).detail);
  };
  helpChannel.addEventListener(OPEN_HELP_EVENT, handler);
  return () => helpChannel.removeEventListener(OPEN_HELP_EVENT, handler);
}
