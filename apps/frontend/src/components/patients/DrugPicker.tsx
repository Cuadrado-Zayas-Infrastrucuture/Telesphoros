import { useEffect, useId, useRef, useState } from 'react';
import { type DrugSearchSuggestion } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { SubmitError } from '@/lib/api';
import { resolveDrug, searchDrugs } from '@/lib/drugList';

const SHOWN = 6;
/** A brand match shows the brand beside the ingredient it finds; the ingredient is what gets recorded. */
function suggestionPresentation(suggestion: DrugSearchSuggestion): { displayName: string; ariaLabel: string } {
  return suggestion.brand
    ? { displayName: `${suggestion.brand} (${suggestion.displayName})`, ariaLabel: `${suggestion.brand} (${suggestion.name})` }
    : { displayName: suggestion.displayName, ariaLabel: suggestion.name };
}

/**
 * Type-ahead over ingredient and brand names, answered by the server from the verified drug list. Typing never selects a code; only an
 * explicit option choice does. The initial value is resolved from the server, so a code the list no longer carries shows as unlisted.
 */
export function DrugPicker({
  patientId,
  value,
  disabled,
  onChange,
}: {
  patientId: string;
  value: string;
  disabled: boolean;
  onChange: (value: string, suggestion?: DrugSearchSuggestion) => void;
}) {
  const id = useId();
  const { apiFetch } = useAuth();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<{ needle: string; items: DrugSearchSuggestion[]; status: 'idle' | 'unavailable' | 'failed' } | null>(null);
  // The initial value's resolved name, kept with its code: a later code is unresolved until its own answer arrives.
  const [resolved, setResolved] = useState<{ rxcui: string; name: string | null; failed: boolean } | null>(null);
  const initialResolved = !value || resolved?.rxcui === value;
  const initialName = resolved?.rxcui === value ? resolved.name : null;
  const typed = useRef(false);
  const needle = query.trim().toLowerCase();
  // A result belongs to the query that asked for it; a newer query shows nothing until its own answer arrives.
  const current = result?.needle === needle ? result : null;
  const suggestions = current?.items.slice(0, SHOWN) ?? [];
  const hasMore = (current?.items.length ?? 0) > SHOWN;
  const status = needle.length < 2 ? 'idle' : (current?.status ?? 'loading');
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [id, active, open]);
  // The initial value is a code, not a name: resolve it once so the field shows what was recorded. State is set only in the answer, never
  // while the effect runs, and a typed query is never overwritten by a late answer.
  useEffect(() => {
    if (!value) return;
    let cancelled = false;
    resolveDrug(apiFetch, patientId, value)
      .then((suggestion) => {
        if (cancelled) return;
        setResolved({ rxcui: value, name: suggestion?.displayName ?? null, failed: false });
        if (!typed.current) setQuery(suggestion?.displayName ?? '');
      })
      .catch(() => {
        if (!cancelled) setResolved({ rxcui: value, name: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [apiFetch, patientId, value]);
  useEffect(() => {
    if (needle.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchDrugs(apiFetch, patientId, needle, SHOWN + 1, controller.signal)
        .then((items) => setResult({ needle, items, status: 'idle' }))
        .catch((error: unknown) => {
          if (error instanceof Error && error.name === 'AbortError') return;
          setResult({ needle, items: [], status: error instanceof SubmitError && error.status === 503 ? 'unavailable' : 'failed' });
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [apiFetch, patientId, needle]);
  const choose = (suggestion: DrugSearchSuggestion) => {
    typed.current = true;
    setQuery(suggestion.displayName);
    onChange(suggestion.rxcui, suggestion);
    setOpen(false);
    setActive(-1);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-drug`}>Drug</Label>
      <Input
        id={`${id}-drug`}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? `${id}-suggestions` : undefined}
        aria-activedescendant={open && active >= 0 && suggestions[active] ? `${id}-option-${active}` : undefined}
        aria-describedby={`${id}-help`}
        placeholder="Ingredient or brand name"
        value={query}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        onFocus={() => {
          setOpen(true);
          setActive(-1);
        }}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onChange={(event) => {
          typed.current = true;
          setQuery(event.target.value);
          onChange('');
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            setActive((index) => (event.key === 'ArrowDown' ? Math.min(index + 1, suggestions.length - 1) : index <= 0 ? suggestions.length - 1 : index - 1));
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            if (suggestions[active]) choose(suggestions[active]);
          } else if (event.key === 'Escape' && open) {
            event.preventDefault();
            setOpen(false);
            setActive(-1);
          }
        }}
      />
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        {/* The rest (a brand finds its ingredient, the record keeps the ingredient, search is answered by the server from this list) is in Drug
            list information below the form (specs/041 D9). */}
        At least two letters. This check covers the bundled drug list only.
      </p>
      {open && (
        <>
          <ul id={`${id}-suggestions`} role="listbox" aria-label="Drug suggestions" className="max-h-64 overflow-y-auto rounded-md border border-border bg-panel">
            {suggestions.map((suggestion, index) => {
              const display = suggestionPresentation(suggestion);
              return (
                <li
                  key={suggestion.rxcui}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-label={display.ariaLabel}
                  aria-selected={active === index}
                  tabIndex={-1}
                  className={`flex min-h-control cursor-pointer items-center px-3 text-sm wrap-anywhere ${active === index ? 'bg-muted' : 'hover:bg-muted'}`}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => choose(suggestion)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      choose(suggestion);
                    }
                  }}
                >
                  {display.displayName}
                </li>
              );
            })}
          </ul>
          <p role="status" className="text-sm text-muted-foreground">
            {needle.length < 2
              ? 'Type two or more letters for suggestions.'
              : status === 'loading'
                ? 'Searching the drug list…'
                : status === 'unavailable'
                  ? 'The drug list is not installed, so no suggestions are available.'
                  : status === 'failed'
                    ? 'Drug search failed. Try again.'
                    : suggestions.length === 0
                      ? 'No matching drugs in the checked list — this check covers the bundled drug list.'
                      : `${suggestions.length} suggestion${suggestions.length === 1 ? '' : 's'}${hasMore ? '. Type more letters to narrow the list' : ''}.`}
          </p>
        </>
      )}
      {value && (
        <p role="status" className="sr-only">
          Selected {initialResolved && !resolved?.failed ? (initialName ?? 'an unlisted drug') : '…'}.
        </p>
      )}
    </div>
  );
}
