import { type DrugListInfo } from '@telesphoros/shared-types';

/** Keep source attribution available without expanding every medication row. The facts come from the server with the list; nothing renders while they load or when the list is not installed. */
export function DrugListInformation({ list }: { list: DrugListInfo | null }) {
  if (!list) return null;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="min-h-control cursor-pointer py-3 text-sm font-medium text-foreground">Drug list information</summary>
      <div className="flex max-w-prose flex-col gap-2 pb-2">
        <p>{list.attribution}</p>
        <p>{list.currencyNotice}</p>
        <p>
          {list.prescribableSource
            ? `Ingredient and brand names: RxNorm ${list.rxnormRelease}, current prescribable content, plus the CPIC drug subset ${list.cpicRelease}. A brand name finds its ingredient; the record keeps the ingredient.`
            : `Ingredient names: RxNorm ${list.rxnormRelease}. CPIC drug subset ${list.cpicRelease}.`}{' '}
          Snapshot accessed {list.accessedAt.slice(0, 10)}. Search is answered by the server from this list.
        </p>
      </div>
    </details>
  );
}
