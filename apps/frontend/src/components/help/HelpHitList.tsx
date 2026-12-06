import { hitKey, type HelpHit } from '@telesphoros/help-content';
import { HelpListRow } from './HelpListRow';
import { hitTitle } from './HelpQuote';

/**
 * A list of articles and words to open next, each a row that adds its answer to the conversation (plan C1-D1). Each row ends in an arrow so it
 * reads as something that opens (slice C1c, plan sections 7 and 8).
 */
export function HelpHitList({ hits, labelledBy, onOpen }: { hits: readonly HelpHit[]; labelledBy?: string; onOpen: (hit: HelpHit) => void }) {
  return (
    <ul aria-labelledby={labelledBy} className="flex flex-col gap-1">
      {hits.map((hit) => (
        <li key={hitKey(hit)}>
          <HelpListRow onSelect={() => onOpen(hit)}>{hitTitle(hit)}</HelpListRow>
        </li>
      ))}
    </ul>
  );
}
