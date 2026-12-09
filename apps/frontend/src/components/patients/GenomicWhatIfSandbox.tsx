import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { GenomicProfileDto, GenomicSimulation } from '@telesphoros/shared-types';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { DrugPicker } from '@/components/patients/DrugPicker';
import { GenomicWhatIfDiff } from '@/components/patients/GenomicWhatIfDiff';
import { Button } from '@/components/ui/Button';
import { readGenomicProfileSimulation } from '@/lib/genomicProfile';
import { PROFILE_WORDS, WHAT_IF_WORDS } from '@/lib/genomicProfileWords';

const MAX_ADDED_CANDIDATES = 5;

type SimAnswer = { simulation: GenomicSimulation; modifiersLoaded: boolean } | 'unavailable' | 'failed';

/**
 * Spec 064 Slice 2: read-only, ephemeral Phenoconversion What-If Sandbox (`What-if sandbox` tab). Lets clinicians toggle simulated stops on
 * current medications and add up to 5 candidate drugs via `DrugPicker`, fetching Before -> In-Scenario modifier notice diffs without saving.
 * A medication row or a drug check can open the tab with a stop or an add already in the scenario (`initialStop` / `initialAdd`); the
 * sandbox itself is unchanged — the scenario is still read-only, never saved, and reset by the clinician.
 */
export function GenomicWhatIfSandbox({
  profile,
  patientId,
  initialStop = [],
  initialAdd = [],
}: {
  profile: GenomicProfileDto;
  patientId: string;
  initialStop?: string[];
  initialAdd?: string[];
}) {
  const { apiFetch } = useAuth();
  const [stoppedRxcuis, setStoppedRxcuis] = useState<string[]>(initialStop);
  // Added candidates keep the name the picker chose with them: the simulation read names only the codes.
  // Seeded adds arrive as codes only, so they start named by their code (the test seeds '456' and expects 'Remove 456 from scenario').
  const [addedCandidates, setAddedCandidates] = useState<{ rxcui: string; name: string }[]>(initialAdd.map((rxcui) => ({ rxcui, name: rxcui })));
  const addedRxcuis = addedCandidates.map((candidate) => candidate.rxcui);
  const [pickerKey, setPickerKey] = useState(0);
  const [answer, setAnswer] = useState<{ key: string; value: SimAnswer } | null>(null);

  const scenarioKey = `${addedRxcuis.join(',')}|${stoppedRxcuis.join(',')}`;
  const hasScenario = addedRxcuis.length > 0 || stoppedRxcuis.length > 0;
  const modifiersLoaded = profile.modifierLists?.loaded === true;

  useEffect(() => {
    if (!hasScenario) return;
    const controller = new AbortController();
    readGenomicProfileSimulation(apiFetch, patientId, { addRxcui: addedRxcuis, stopRxcui: stoppedRxcuis }, controller.signal)
      .then((read) => {
        if (controller.signal.aborted) return;
        const value: SimAnswer =
          read.kind === 'unavailable' || !read.profile.simulation
            ? 'unavailable'
            : { simulation: read.profile.simulation, modifiersLoaded: read.profile.modifierLists?.loaded === true };
        setAnswer({ key: scenarioKey, value });
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || caught instanceof SessionEndedError) return;
        setAnswer({ key: scenarioKey, value: 'failed' });
      });
    return () => controller.abort();
  }, [apiFetch, patientId, addedRxcuis, stoppedRxcuis, hasScenario, scenarioKey]);

  const toggleStop = (rxcui: string) => {
    setStoppedRxcuis((current) => (current.includes(rxcui) ? current.filter((id) => id !== rxcui) : [...current, rxcui]));
  };

  const addCandidate = (rxcui: string, suggestion?: { displayName: string }) => {
    if (!rxcui) return;
    setAddedCandidates((current) => {
      if (current.some((candidate) => candidate.rxcui === rxcui) || current.length >= MAX_ADDED_CANDIDATES) return current;
      return [...current, { rxcui, name: suggestion?.displayName ?? rxcui }];
    });
    setPickerKey((n) => n + 1);
  };

  const removeCandidate = (rxcui: string) => {
    setAddedCandidates((current) => current.filter((candidate) => candidate.rxcui !== rxcui));
  };

  const resetScenario = () => {
    setStoppedRxcuis([]);
    setAddedCandidates([]);
    setAnswer(null);
    setPickerKey((n) => n + 1);
  };

  const currentResult: SimAnswer | 'loading' | null = !hasScenario ? null : answer?.key === scenarioKey ? answer.value : 'loading';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="genomic-what-if-heading" className="font-semibold">
          {WHAT_IF_WORDS.heading}
        </h3>
        <p className="rounded-lg border border-divider bg-surface px-3 py-2 text-sm text-foreground">{WHAT_IF_WORDS.banner}</p>
        {!modifiersLoaded && <p className="text-sm text-muted-foreground">{WHAT_IF_WORDS.modifiersUnloaded}</p>}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-lg border border-divider bg-panel p-4">
          <h4 className="text-sm font-semibold">{WHAT_IF_WORDS.stopHeading}</h4>
          {profile.medications.length === 0 ? (
            <p className="text-sm text-muted-foreground">{WHAT_IF_WORDS.stopEmpty}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {profile.medications.map((med, index) => {
                const labelName = med.name ?? med.rxcui;
                const stopped = stoppedRxcuis.includes(med.rxcui);
                return (
                  <Button
                    key={`${med.rxcui}-${index}`}
                    type="button"
                    size="sm"
                    variant={stopped ? 'default' : 'outline'}
                    aria-pressed={stopped}
                    aria-label={stopped ? `Keep ${labelName} active` : `Simulate stopping ${labelName}`}
                    onClick={() => toggleStop(med.rxcui)}
                  >
                    {stopped ? `Stopped in sandbox: ${labelName}` : `Simulate stopping ${labelName}`}
                  </Button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-divider bg-panel p-4">
          <h4 className="text-sm font-semibold">{WHAT_IF_WORDS.addHeading}</h4>
          <DrugPicker key={pickerKey} patientId={patientId} value="" disabled={addedCandidates.length >= MAX_ADDED_CANDIDATES} onChange={addCandidate} />
          {addedCandidates.length >= MAX_ADDED_CANDIDATES && <p className="text-xs text-muted-foreground">{WHAT_IF_WORDS.addLimitReached}</p>}
          {addedCandidates.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {addedCandidates.map((candidate) => {
                const label = candidate.name;
                return (
                  <Button
                    key={candidate.rxcui}
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Remove ${label} from scenario`}
                    onClick={() => removeCandidate(candidate.rxcui)}
                  >
                    {label}
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {hasScenario && (
        <div className="flex items-center justify-end">
          <Button type="button" size="sm" variant="outline" onClick={resetScenario}>
            {WHAT_IF_WORDS.reset}
          </Button>
        </div>
      )}

      {currentResult === null && <p className="text-sm text-muted-foreground">{WHAT_IF_WORDS.emptyScenario}</p>}
      {currentResult === 'loading' && (
        <p role="status" className="text-sm text-muted-foreground">
          {WHAT_IF_WORDS.loading}
        </p>
      )}
      {currentResult === 'unavailable' && <p className="text-sm">{PROFILE_WORDS.unavailable}</p>}
      {currentResult === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          {WHAT_IF_WORDS.failed}
        </p>
      )}
      {currentResult !== null && typeof currentResult === 'object' && <GenomicWhatIfDiff simulation={currentResult.simulation} modifiersLoaded={currentResult.modifiersLoaded} />}
    </div>
  );
}
