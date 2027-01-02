import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REASON_MESSAGES, REVIEWER_ACTIONS } from '@telesphoros/cpic-schema/vocabulary';
import { GLOSSARY_EN } from '@telesphoros/help-content';
import { genomicProfileDtoSchema, type CandidateNotice, type ContextNotice, type GenomicProfileDto } from '@telesphoros/shared-types';
import { readGenomicProfile } from '@/lib/genomicProfile';
import { SIGNED_ASSESSMENT_SCOPE, SIGNED_KNOWLEDGE_LABEL } from '@/components/SignedKnowledgeLabel';
import { CANDIDATE_WORDS, DECISION_WORDS, GLOSSARY_WORDS, LIST_WORDS, NOT_SAFE_SENTENCE, NOTICE_WORDS } from '@/lib/genomicProfileWords';
import { RecordingHeldContext } from '@/lib/patientIdentity';
import { NO_GUIDANCE_MARKER } from '@/lib/resultStatus';
import { useGenomicProfile } from '@/hooks/useGenomicProfile';
import { GenomicGenesSection } from './GenomicGenesSection';
import { GenomicGlossary } from './GenomicGlossary';
import { GenomicProfileSection } from './GenomicProfileSection';

/** The two tabs that show the profile, reading it once between them and sharing one glossary, as the patient page does. */
function Profile({ patientId, showResults = false }: { patientId: string; showResults?: boolean }) {
  const state = useGenomicProfile(patientId);
  return (
    <GenomicGlossary>
      <GenomicProfileSection patientId={patientId} state={state} showResults={showResults} />
      <div data-testid="genes">
        <GenomicGenesSection state={state} />
      </div>
    </GenomicGlossary>
  );
}

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['clinician'] as string[] }));
vi.mock('@/auth/AuthProvider', async (original) => ({ ...(await original<typeof import('@/auth/AuthProvider')>()), useAuth: () => auth }));

// Synthetic patient, invented genes and phenotypes, placeholder wording: nothing here is CPIC content. The drug ids are the bundled list's.
const PATIENT = '22222222-2222-4222-8222-222222222222';
const EVALUATION = '66666666-6666-4666-8666-666666666666';
const OTHER_EVALUATION = '77777777-7777-4777-8777-777777777777';
const REPORT = '11111111-1111-4111-8111-111111111111';
const SIMVASTATIN = '36567';
const SERTRALINE = '36437';
const CLOPIDOGREL = '32968';
const COMBINATION = '1945211';
const HELD_REASON = 'duplicate-gene-conflict';
const source = (evaluationId: string, phenotype: string | null) => ({
  evaluationId,
  reportId: REPORT,
  evaluatedAt: '2026-11-04T00:00:00Z',
  state: phenotype ? 'canonical' : 'unsupported-source',
  phenotype,
  diplotype: phenotype ? '*2/*2' : null,
  activityScore: null,
  reasonCode: null,
});
const result = (id: string, outcome: string, genes: string[], extra: Partial<GenomicProfileDto['medications'][number]['results'][number]> = {}) => ({
  evaluationId: EVALUATION,
  resultId: id,
  outcome,
  reasonCode: null,
  strength: null,
  recommendationText: null,
  implication: null,
  citation: null,
  genes,
  ...extra,
});
const reviewCheck = {
  rxcui: SIMVASTATIN,
  name: 'simvastatin',
  word: 'review' as const,
  knowledgeChanged: true,
  conflict: false,
  results: [
    result('55555555-5555-4555-8555-555555555551', 'shown', ['GENEA'], {
      strength: 'Strong',
      recommendationText: '[Synthetic recommendation text]',
      citation: { guidelineId: 'syn-guideline', guidelineVersion: '1', locator: { table: 'Table 2', row: 'Synthetic Poor' }, verification: 'verified' },
    }),
  ],
};
const profile: GenomicProfileDto = {
  patientId: PATIENT,
  clinicalUse: 'not-approved',
  capped: false,
  genes: [
    { gene: 'GENEA', status: 'resolved', sources: [source(EVALUATION, 'Synthetic Poor')] },
    { gene: 'GENEB', status: 'conflict', sources: [source(EVALUATION, 'Synthetic Normal'), source(OTHER_EVALUATION, 'Synthetic Poor')] },
  ],
  awaitingLinkReview: [{ evaluationId: '88888888-8888-4888-8888-888888888888', reportId: REPORT }],
  medications: [
    reviewCheck,
    {
      rxcui: SERTRALINE,
      name: 'sertraline',
      word: 'held',
      knowledgeChanged: false,
      conflict: true,
      results: [result('55555555-5555-4555-8555-555555555552', 'held', ['GENEB', 'GENEC'], { reasonCode: HELD_REASON })],
    },
    { rxcui: CLOPIDOGREL, name: 'clopidogrel', word: 'no-guideline-loaded', knowledgeChanged: false, conflict: false, results: [] },
    { rxcui: COMBINATION, name: '5-hydroxytryptophan / melatonin', word: 'no-guideline-loaded', knowledgeChanged: false, conflict: false, combination: true, results: [] },
  ],
  check: null,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
// The drug picker no longer reads a client list: the mock answers its search and resolve from the same canned suggestions the server ranking
// would return (zocor finds simvastatin by its brand, fluvoxamine by its ingredient name).
const DRUG_LIST = {
  version: 'a'.repeat(64),
  rxnormRelease: 'fixture',
  cpicRelease: 'fixture',
  attribution: 'fixture',
  currencyNotice: 'fixture',
  accessedAt: '2026-01-05T00:00:00.000Z',
};
const DRUG_SEARCH: Record<string, { rxcui: string; name: string; displayName: string; tty: 'IN' | 'MIN'; brand?: string }[]> = {
  zocor: [{ rxcui: SIMVASTATIN, name: 'simvastatin', displayName: 'simvastatin', tty: 'IN', brand: 'Zocor' }],
  fluvoxamine: [{ rxcui: '42355', name: 'fluvoxamine', displayName: 'fluvoxamine', tty: 'IN' }],
};
const serve = (body: GenomicProfileDto) => {
  auth.apiFetch.mockImplementation(async (path: string) => {
    if (path.includes('/medications/drugs/search')) {
      const q = new URL(path, 'http://synthetic').searchParams.get('q') ?? '';
      return json({ list: DRUG_LIST, items: DRUG_SEARCH[q] ?? [] });
    }
    const resolved = path.match(/\/medications\/drugs\/([0-9]+)$/);
    if (resolved) {
      const item = Object.values(DRUG_SEARCH)
        .flat()
        .find((candidate) => candidate.rxcui === resolved[1]);
      return item ? json({ list: DRUG_LIST, item }) : json({ message: 'Drug not found in the verified list.' }, 404);
    }
    if (path.endsWith('/medications/drugs')) return json({ list: DRUG_LIST });
    const rxcui = new URL(path, 'http://synthetic').searchParams.get('rxcui');
    if (rxcui === null) return json(body);
    return json({ ...body, check: { ...reviewCheck, rxcui, name: null } });
  });
};
const show = async () => {
  render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  return screen.findByText('1 of 4 current medications has guidance to review');
};
const list = () => within(screen.getByRole('region', { name: LIST_WORDS.regionLabel }));
/** Opens a medicine from the list (specs/066 5.2: one is open at a time) and returns it. A medicine already open stays as it is. */
const row = (name: string) => {
  const open = screen.queryByRole('article', { name });
  if (open) return open;
  fireEvent.click(list().getByRole('button', { name: (accessible) => accessible === name || accessible.startsWith(`${name} `) }));
  return screen.getByRole('article', { name });
};
/** Everything the profile says, over every medicine opened in turn with its evidence. */
const everyText = async () => {
  let text = '';
  for (const name of NAMES) {
    const why = within(row(name)).queryByRole('button', { name: 'Why, and the evidence' });
    if (why) await userEvent.click(why);
    text += ` ${document.body.textContent}`;
  }
  return text.split(NOT_SAFE_SENTENCE).join(' ');
};
/** Opens the class comparison or the sandbox, and returns its content. */
const openPart = async (name: string) => {
  const button = screen.getByRole('button', { name });
  await userEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  return within(document.getElementById(button.getAttribute('aria-controls')!)!);
};
const NAMES = ['simvastatin', 'sertraline', 'clopidogrel', '5-hydroxytryptophan / melatonin'];

beforeEach(() => {
  auth.apiFetch.mockReset();
  serve(profile);
});

it('the fixture is a valid profile response, so the cases below test the screen and not the fixture', () => {
  expect(() => genomicProfileDtoSchema.parse(profile)).not.toThrow();
});

it('leads with a summary that counts only guidance to review, and the notice for reports waiting for their patient link', async () => {
  await show();
  expect(screen.getAllByRole('status')[0]).toHaveTextContent('1 report is waiting for review. A second person has not yet confirmed that it belongs to this patient');
});

it('gives each medication its word and the sentence the word always carries (G3 draft)', async () => {
  await show();
  expect(within(row('simvastatin')).getByText('Recommendation')).toBeInTheDocument();
  const held = within(row('sertraline'));
  expect(held.getByText('On hold: needs review')).toBeInTheDocument();
  expect(held.getByText(`${REASON_MESSAGES[HELD_REASON]} ${REVIEWER_ACTIONS[HELD_REASON]}`)).toBeInTheDocument();
  expect(held.getByText('A reviewer needs to act on this hold. You do not need to do anything.')).toBeInTheDocument();
  // The list's groups are the outcome words themselves, with no empty group; the two no-guidance words are never lumped as "Other".
  const groups = list().getAllByRole('heading', { level: 4 });
  expect(groups.map((heading) => heading.textContent)).toEqual(['Recommendation', 'On hold: needs review', 'No guideline for 2 drugs']);
  expect(list().getByText(NOT_SAFE_SENTENCE)).toBeInTheDocument();
  const none = within(row('clopidogrel'));
  expect(none.getByText('No guideline for this drug')).toBeInTheDocument();
  expect(none.getByText('The loaded guidelines do not cover this drug. This does not mean it is safe.')).toBeInTheDocument();
});

it('quotes the recommendation with its strength and the gene it rests on (layer 1)', async () => {
  await show();
  const simvastatin = within(row('simvastatin'));
  expect(simvastatin.getByText('[Synthetic recommendation text]').tagName).toBe('BLOCKQUOTE');
  expect(simvastatin.getByRole('button', { name: 'Strength' })).toBeInTheDocument();
  expect(simvastatin.getByText(/: Strong/)).toBeInTheDocument();
  expect(simvastatin.getByText("Because GENEA is Synthetic Poor in this patient's report.")).toBeInTheDocument();
  // a held result has no wording to quote
  expect(within(row('sertraline')).queryByRole('blockquote')).not.toBeInTheDocument();
});

it('says on the row when guidelines changed, when reports disagree, and when a product is a combination', async () => {
  await show();
  const changed = 'The guidelines have changed since this result was made. A pharmacist must check whether it still applies.';
  expect(within(row('simvastatin')).getByText(changed)).toBeInTheDocument();
  expect(within(row('sertraline')).queryByText(changed)).not.toBeInTheDocument();
  expect(within(row('sertraline')).getByText('Two reports disagree about GENEB. Both are shown under the evidence.')).toBeInTheDocument();
  const combination = 'Combination product: checked only as the combination. Its ingredients are not checked separately.';
  expect(within(row('5-hydroxytryptophan / melatonin')).getByText(combination)).toBeInTheDocument();
  expect(within(row('clopidogrel')).queryByText(combination)).not.toBeInTheDocument();
});

it('opens why and the evidence on request (layers 2 and 3)', async () => {
  await show();
  const simvastatin = within(row('simvastatin'));
  expect(simvastatin.queryByText('CPIC gives no separate implication for this result.')).not.toBeInTheDocument();
  await userEvent.click(simvastatin.getByRole('button', { name: 'Why, and the evidence' }));
  expect(simvastatin.getByRole('button', { name: 'Hide why and the evidence' })).toHaveAttribute('aria-expanded', 'true');
  expect(simvastatin.getByText('CPIC gives no separate implication for this result.')).toBeInTheDocument();
  expect(simvastatin.getByText('Table 2, Synthetic Poor')).toBeInTheDocument();
  expect(simvastatin.getByText('syn-guideline, version 1')).toBeInTheDocument();
  expect(simvastatin.getByText('Verified')).toBeInTheDocument();
  // a row with no matching result has nothing to open
  expect(within(row('clopidogrel')).queryByRole('button', { name: 'Why, and the evidence' })).not.toBeInTheDocument();
});

it('shows one card per gene, and "Not tested" for a gene a guideline needs that no confirmed report includes', async () => {
  await show();
  expect(screen.getAllByText('Synthetic Poor').length).toBeGreaterThan(0);
  expect(screen.getByText('Two reports disagree. Both are shown under the evidence of each medication that uses this gene.')).toBeInTheDocument();
  const untested = genes().getByRole('heading', { name: 'GENEC' }).closest('li')!;
  expect(within(untested).getByText('Not tested')).toBeInTheDocument();
});

it('says when the profile does not include every report', async () => {
  serve({ ...profile, capped: true });
  await show();
  // on both tabs that are built from it
  expect(screen.getAllByText('Not every report is included here. Open Reports for the rest.')).toHaveLength(2);
});

it('says when no medication is recorded, and points to recording them instead of reading as nothing to review', async () => {
  serve({ ...profile, medications: [], awaitingLinkReview: [] });
  render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  expect(await screen.findByText('No active medications are recorded on this chart.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Review medications on this chart.' })).toHaveAttribute('href', '/#medications-heading');
});

it('answers in place when the environment does not serve the profile (503)', async () => {
  auth.apiFetch.mockImplementation(async () => json({}, 503));
  render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  expect(await screen.findAllByText('The genomic profile is not available in this environment.')).toHaveLength(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('answers in place when the read fails, with a retry that reads again', async () => {
  auth.apiFetch.mockImplementationOnce(async () => json({}, 500));
  render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  expect((await screen.findAllByRole('alert')).map((alert) => alert.textContent)).toEqual(Array(2).fill('Could not read the genomic profile.'));
  fireEvent.click(screen.getAllByRole('button', { name: 'Retry the genomic profile' })[0]!);
  expect(await screen.findByText('1 of 4 current medications has guidance to review')).toBeInTheDocument();
});

it('checks a drug before prescribing by its RxNorm id, from a brand or an ingredient name, and saves nothing', async () => {
  await show();
  const check = within(screen.getByRole('heading', { name: 'Check a drug before prescribing' }).parentElement!);
  expect(check.getByText('Nothing is saved.')).toBeInTheDocument();
  await userEvent.type(check.getByRole('combobox', { name: 'Drug' }), 'zocor');
  await userEvent.click(await check.findByRole('option', { name: /Zocor/ }));
  expect(await check.findByRole('article', { name: 'simvastatin' })).toBeInTheDocument();
  const calls = auth.apiFetch.mock.calls as [string, RequestInit | undefined][];
  expect(calls.some(([path]) => path === `/api/v1/patients/${PATIENT}/genomic-profile?rxcui=${SIMVASTATIN}`)).toBe(true);
  // every request is a read
  expect(calls.every(([, init]) => init?.method === undefined || init.method === 'GET')).toBe(true);
});

it('never reassures: no rendered text says safe, no interaction, normal response or OK, except the sentence that says the opposite', async () => {
  await show();
  const text = await everyText();
  expect(text).not.toMatch(/\bsafe\b|no interaction|normal response|\bOK\b|all clear|no issues/i);
});

it('refuses a response for another patient, or a check for another drug, as a failure', async () => {
  auth.apiFetch.mockImplementation(async () => json({ ...profile, patientId: '33333333-3333-4333-8333-333333333333' }));
  await expect(readGenomicProfile(auth.apiFetch, PATIENT)).rejects.toThrow('Could not read the genomic profile.');
  auth.apiFetch.mockImplementation(async () => json({ ...profile, check: { ...reviewCheck, rxcui: SERTRALINE } }));
  await expect(readGenomicProfile(auth.apiFetch, PATIENT, SIMVASTATIN)).rejects.toThrow('Could not read the genomic profile.');
  // control
  serve(profile);
  await expect(readGenomicProfile(auth.apiFetch, PATIENT, SIMVASTATIN)).resolves.toMatchObject({ kind: 'loaded' });
});

// Spec 045 slice N3. An invented modifier list: GENEA is not a real gene, and these drugs are not listed against anything by any real source.
const modifier = (
  medication: ContextNotice['medication'],
  effect: ContextNotice['effect'],
  strength: ContextNotice['strength'],
  row: string | null = '4',
  sourceUrl = 'https://synthetic.invalid/modifiers',
): ContextNotice => ({
  kind: 'gene-modifier',
  gene: 'GENEA',
  medication,
  effect,
  strength,
  source: { listId: 'syn-modifiers', source: 'Synthetic modifier table', sourceVersion: '2026-01', sourceUrl, table: 'Table S1', row },
});
const sertralineLowers = modifier({ rxcui: SERTRALINE, name: 'sertraline', startRecorded: true }, 'inhibitor', 'strong');
const simvastatinRaises = modifier({ rxcui: SIMVASTATIN, name: 'simvastatin', startRecorded: false }, 'inducer', 'moderate', null);
const withNotices = (notices: ContextNotice[] = [sertralineLowers, simvastatinRaises]): GenomicProfileDto => ({
  ...profile,
  modifierLists: { loaded: true },
  genes: profile.genes.map((gene) => (gene.gene === 'GENEA' ? { ...gene, contextNotices: [sertralineLowers] } : gene)),
  medications: profile.medications.map((check) => (check.rxcui === SIMVASTATIN ? { ...check, contextNotices: notices } : check)),
});
const sertralineOnRow = `Sertraline, which this patient takes, strongly lowers GENEA activity. ${NOTICE_WORDS.rowEnd}`;
const simvastatinOnRow = `Simvastatin itself moderately raises GENEA activity. ${NOTICE_WORDS.startNotRecorded} ${NOTICE_WORDS.rowEnd}`;
const sertralineOnCard = `Sertraline, which this patient takes, strongly lowers GENEA activity. ${NOTICE_WORDS.cardEnd}`;
const genes = () => within(screen.getByTestId('genes'));
const geneCard = (gene: string) => within(genes().getByRole('heading', { name: gene }).closest('li')!);

it('the N3 fixture is a valid profile response', () => {
  expect(() => genomicProfileDtoSchema.parse(withNotices())).not.toThrow();
});

it('says on the row, in everyday words and in the order sent, when a medication this patient takes can change the gene the guidance rests on', async () => {
  serve(withNotices());
  await show();
  const simvastatin = within(row('simvastatin'));
  expect(simvastatin.getByText(NOTICE_WORDS.lead)).toBeInTheDocument();
  expect(simvastatin.getByText(sertralineOnRow)).toBeInTheDocument();
  // the checked drug as its own modifier, with no start recorded
  expect(simvastatin.getByText(simvastatinOnRow)).toBeInTheDocument();
  const text = row('simvastatin').textContent!;
  expect(text.indexOf(sertralineOnRow)).toBeLessThan(text.indexOf(simvastatinOnRow));
  // shown without opening anything, after the quoted recommendation
  expect(simvastatin.getByRole('button', { name: 'Why, and the evidence' })).toHaveAttribute('aria-expanded', 'false');
  expect(text.indexOf('[Synthetic recommendation text]')).toBeLessThan(text.indexOf(NOTICE_WORDS.lead));
  // a row the server sent no notice for says nothing about modifiers
  expect(within(row('sertraline')).queryByText(NOTICE_WORDS.lead)).not.toBeInTheDocument();
  expect(within(row('clopidogrel')).queryByText(NOTICE_WORDS.lead)).not.toBeInTheDocument();
});

it("says it on the gene's card too, with the source on the line under it", async () => {
  serve(withNotices());
  await show();
  const card = geneCard('GENEA');
  expect(card.getByText(NOTICE_WORDS.lead)).toBeInTheDocument();
  expect(card.getByText(sertralineOnCard)).toBeInTheDocument();
  expect(card.getByText('Source: Synthetic modifier table, version 2026-01, Table S1, row 4.')).toBeInTheDocument();
  expect(geneCard('GENEB').queryByText(NOTICE_WORDS.lead)).not.toBeInTheDocument();
});

it("puts the source's own terms and where the list says it under the evidence, one step away (PN-7)", async () => {
  serve(withNotices());
  await show();
  const simvastatin = within(row('simvastatin'));
  expect(simvastatin.queryByText('Sertraline: listed as a strong inhibitor of GENEA.')).not.toBeInTheDocument();
  await userEvent.click(simvastatin.getByRole('button', { name: 'Why, and the evidence' }));
  expect(simvastatin.getByRole('heading', { name: NOTICE_WORDS.evidenceHeading })).toBeInTheDocument();
  expect(simvastatin.getByText('Sertraline: listed as a strong inhibitor of GENEA.')).toBeInTheDocument();
  expect(simvastatin.getByText('Simvastatin: listed as a moderate inducer of GENEA.')).toBeInTheDocument();
  expect(simvastatin.getByText('Source: Synthetic modifier table, version 2026-01, Table S1, row 4.')).toBeInTheDocument();
  // a null row is left out, not printed as "row null"
  expect(simvastatin.getByText('Source: Synthetic modifier table, version 2026-01, Table S1.')).toBeInTheDocument();
  const links = simvastatin.getAllByRole('link', { name: NOTICE_WORDS.openSource });
  expect(links).toHaveLength(2);
  expect(links[0]).toHaveAttribute('href', 'https://synthetic.invalid/modifiers');
});

it('links a source only over https, and still names it otherwise', async () => {
  serve(withNotices([modifier({ rxcui: SERTRALINE, name: 'sertraline', startRecorded: true }, 'inhibitor', 'strong', '4', 'javascript:alert(1)')]));
  await show();
  const simvastatin = within(row('simvastatin'));
  await userEvent.click(simvastatin.getByRole('button', { name: 'Why, and the evidence' }));
  expect(simvastatin.getByText('Source: Synthetic modifier table, version 2026-01, Table S1, row 4.')).toBeInTheDocument();
  expect(simvastatin.queryByRole('link', { name: NOTICE_WORDS.openSource })).not.toBeInTheDocument();
});

it('says the same in the drug checked before prescribing', async () => {
  auth.apiFetch.mockImplementation(async (path: string) => {
    // The picker reads the drug search from the server, as in serve() above; without these branches its search would read the profile.
    if (path.includes('/medications/drugs/search')) {
      const q = new URL(path, 'http://synthetic').searchParams.get('q') ?? '';
      return json({ list: DRUG_LIST, items: DRUG_SEARCH[q] ?? [] });
    }
    const resolved = path.match(/\/medications\/drugs\/([0-9]+)$/);
    if (resolved) {
      const item = Object.values(DRUG_SEARCH)
        .flat()
        .find((candidate) => candidate.rxcui === resolved[1]);
      return item ? json({ list: DRUG_LIST, item }) : json({ message: 'Drug not found in the verified list.' }, 404);
    }
    if (path.endsWith('/medications/drugs')) return json({ list: DRUG_LIST });
    const rxcui = new URL(path, 'http://synthetic').searchParams.get('rxcui');
    if (rxcui === null) return json(profile);
    return json({ ...profile, modifierLists: { loaded: true }, check: { ...reviewCheck, rxcui, name: null, contextNotices: [sertralineLowers] } });
  });
  await show();
  const check = within(screen.getByRole('heading', { name: 'Check a drug before prescribing' }).parentElement!);
  await userEvent.type(check.getByRole('combobox', { name: 'Drug' }), 'zocor');
  await userEvent.click(await check.findByRole('option', { name: /Zocor/ }));
  const answer = within(await check.findByRole('article', { name: 'simvastatin' }));
  expect(answer.getByText(sertralineOnRow)).toBeInTheDocument();
});

it('always says, under the medications heading, what the check covers or that it is not running yet (N3-D2, PN-6)', async () => {
  serve(withNotices());
  await show();
  expect(screen.getByText(NOTICE_WORDS.coverageLoaded)).toBeInTheDocument();
  expect(screen.queryByText(NOTICE_WORDS.coverageNotLoaded)).not.toBeInTheDocument();
  cleanup();
  serve({ ...profile, modifierLists: { loaded: false } });
  await show();
  expect(screen.getByText(NOTICE_WORDS.coverageNotLoaded)).toBeInTheDocument();
  cleanup();
  // an API that sends no modifierLists at all is not checking either
  serve(profile);
  await show();
  expect(screen.getByText(NOTICE_WORDS.coverageNotLoaded)).toBeInTheDocument();
  expect(screen.queryByText(NOTICE_WORDS.coverageLoaded)).not.toBeInTheDocument();
});

it('opens and closes "About this check" from the ⓘ', async () => {
  await show();
  expect(screen.queryByText(NOTICE_WORDS.about)).not.toBeInTheDocument();
  const about = screen.getByRole('button', { name: NOTICE_WORDS.aboutLabel });
  await userEvent.click(about);
  expect(about).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(NOTICE_WORDS.about)).toBeInTheDocument();
  await userEvent.click(about);
  expect(screen.queryByText(NOTICE_WORDS.about)).not.toBeInTheDocument();
});

it('changes nothing else on the screen: without the notice texts, the page reads exactly as the same profile without notices (PN-4)', async () => {
  serve(withNotices());
  await show();
  const withText = document.body.textContent!;
  cleanup();
  serve({ ...withNotices(), genes: profile.genes, medications: profile.medications });
  await show();
  const withoutText = document.body.textContent!;
  const noticeTexts = [
    `${LIST_WORDS.canChange}. `,
    NOTICE_WORDS.lead,
    GLOSSARY_WORDS.phenoconversion,
    'Read more in Help',
    sertralineOnRow,
    simvastatinOnRow,
    sertralineOnCard,
    'Source: Synthetic modifier table, version 2026-01, Table S1, row 4.',
  ];
  const stripped = noticeTexts.reduce((text, notice) => text.split(notice).join(''), withText);
  expect(stripped).toBe(withoutText);
  // control: the notices were there to strip
  expect(withText).not.toBe(withoutText);
});

it('never reassures with or without notices: no text says safe, no interaction, not affected or none (PN-5)', async () => {
  for (const body of [withNotices(), { ...profile, modifierLists: { loaded: true } }, { ...profile, modifierLists: { loaded: false } }]) {
    serve(body);
    await show();
    await userEvent.click(screen.getByRole('button', { name: NOTICE_WORDS.aboutLabel }));
    const text = await everyText();
    expect(text).not.toMatch(/\bsafe\b|no interaction|not affected|\bnone\b/i);
    cleanup();
  }
});

// Spec 044 slice B part 2: the glossary. Its entries are the signed ones in packages/help-content (B2-D2, signed 2026-12-14); the fixture's genes stay invented.
const entryOf = (id: string) => GLOSSARY_EN.find((item) => item.id === id)!;
const drawer = () => within(document.getElementById('genomic-glossary')!);
const withGlossaryPhenotype: GenomicProfileDto = {
  ...profile,
  genes: profile.genes.map((gene) => (gene.gene === 'GENEA' ? { ...gene, sources: [source(EVALUATION, 'Poor Metabolizer')] } : gene)),
};

it('opens a word on the row in the glossary drawer, says who signed the entry, and returns focus to the word when closed', async () => {
  // The check row's word is now the outcome badge (C2/C3/M3), so the glossary word on a row is the class peer's word.
  const withClassProfile: GenomicProfileDto = {
    ...profile,
    classComparisons: [
      {
        id: 'statins',
        label: 'Statins (HMG-CoA reductase inhibitors)',
        atcPrefix: 'C10AA',
        sourceCitation: 'WHO ATC C10AA',
        activeMedicationRxcuis: [SIMVASTATIN],
        peers: [
          {
            rxcui: SIMVASTATIN,
            name: 'simvastatin',
            displayName: 'simvastatin',
            isActiveMedication: true,
            evaluatedInStoredReports: true,
            check: reviewCheck,
            genes: ['GENEA'],
          },
        ],
      },
    ],
  };
  serve(withClassProfile);
  render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  await screen.findByText('1 of 4 current medications has guidance to review');
  const classes = await openPart('By clinical class');
  const peer = within(classes.getByRole('article', { name: 'simvastatin' }));
  const word = peer.getByRole('button', { name: 'Recommendation' });
  // the drawer's text is in the page only while it is open
  expect(screen.queryByText(entryOf('guidance-to-review').body)).not.toBeInTheDocument();
  await userEvent.click(word);
  expect(drawer().getByText(entryOf('guidance-to-review').body)).toBeInTheDocument();
  expect(drawer().getByText('Reviewed and signed by Jan, Founder / Pharmacist, on 2026-12-14.')).toBeInTheDocument();
  await userEvent.click(drawer().getByRole('button', { name: GLOSSARY_WORDS.close }));
  expect(screen.queryByText(entryOf('guidance-to-review').body)).not.toBeInTheDocument();
  expect(word).toHaveFocus();
});

it("opens the gene's value from the row's because-line and from its card, and the sentence still reads whole", async () => {
  serve(withGlossaryPhenotype);
  await show();
  const value = within(row('simvastatin')).getByRole('button', { name: 'Poor Metabolizer' });
  expect(value.closest('p')).toHaveTextContent("Because GENEA is Poor Metabolizer in this patient's report.");
  expect(geneCard('GENEA').getByRole('button', { name: 'Poor Metabolizer' })).toBeInTheDocument();
  await userEvent.click(value);
  expect(drawer().getByText(entryOf('poor-metabolizer').body)).toBeInTheDocument();
});

it('opens "Not tested" on the gene card in the glossary drawer, and returns focus to it when closed', async () => {
  await show();
  const untested = genes().getByRole('heading', { name: 'GENEC' }).closest('li')!;
  const word = within(untested).getByRole('button', { name: 'Not tested' });
  await userEvent.click(word);
  expect(drawer().getByText(entryOf('not-tested').body)).toBeInTheDocument();
  await userEvent.click(drawer().getByRole('button', { name: GLOSSARY_WORDS.close }));
  expect(word).toHaveFocus();
});

it('leaves a word with no entry as plain text, guessing nothing', async () => {
  await show();
  const simvastatin = within(row('simvastatin'));
  expect(simvastatin.queryByRole('button', { name: 'Synthetic Poor' })).not.toBeInTheDocument();
  expect(simvastatin.getByText("Because GENEA is Synthetic Poor in this patient's report.")).toBeInTheDocument();
  expect(geneCard('GENEA').queryByRole('button', { name: 'Synthetic Poor' })).not.toBeInTheDocument();
});

it('lists every term from the ⓘ, and moves between an entry and the list inside the drawer', async () => {
  await show();
  await userEvent.click(screen.getAllByRole('button', { name: GLOSSARY_WORDS.listTitle })[0]!);
  for (const item of GLOSSARY_EN) expect(drawer().getByRole('button', { name: item.term })).toBeInTheDocument();
  await userEvent.click(drawer().getByRole('button', { name: 'Diplotype' }));
  expect(drawer().getByText(entryOf('diplotype').body)).toBeInTheDocument();
  expect(drawer().getByRole('heading', { name: 'Diplotype' })).toHaveFocus();
  await userEvent.click(drawer().getByRole('button', { name: GLOSSARY_WORDS.allTerms }));
  expect(drawer().getByRole('button', { name: 'Phenoconversion' })).toBeInTheDocument();
  expect(drawer().queryByText(entryOf('diplotype').body)).not.toBeInTheDocument();
});

it('opens Phenoconversion from the notice', async () => {
  serve(withNotices());
  await show();
  await userEvent.click(within(row('simvastatin')).getByRole('button', { name: GLOSSARY_WORDS.phenoconversion }));
  expect(drawer().getByText(entryOf('phenoconversion').body)).toBeInTheDocument();
});

// Spec 044 slice B part 2b: "Record a decision" (D9, B2-D4) and K2c's signed-knowledge label (B2-D5).
afterEach(() => vi.unstubAllEnvs());
const signedResults = reviewCheck.results.map((item) => ({ ...item, scope: SIGNED_ASSESSMENT_SCOPE }));
const withSignedSimvastatin: GenomicProfileDto = {
  ...profile,
  medications: profile.medications.map((check) => (check.rxcui === SIMVASTATIN ? { ...check, results: signedResults } : check)),
};

it('offers "Record a decision" under the evidence, as a link to the result in the results list where decisions are on', async () => {
  await show();
  const simvastatin = within(row('simvastatin'));
  // Layer 1 offers it beside "Copy the evidence for this drug", before the evidence is opened; the layers offer it again, per result.
  expect(simvastatin.getByRole('link', { name: DECISION_WORDS.recordHere })).toHaveAttribute('href', '/?result=55555555-5555-4555-8555-555555555551');
  await userEvent.click(simvastatin.getByRole('button', { name: 'Why, and the evidence' }));
  expect(simvastatin.getAllByRole('link', { name: DECISION_WORDS.recordHere })).toHaveLength(2);
  // nothing is written from the profile
  const calls = auth.apiFetch.mock.calls as [string, RequestInit | undefined][];
  expect(calls.every(([, init]) => init?.method === undefined || init.method === 'GET')).toBe(true);
});

it('offers it as a link in the synthetic staging too, where decisions document intent only', async () => {
  vi.stubEnv('VITE_SYNTHETIC_ASSESSMENT', 'true');
  await show();
  const simvastatin = within(row('simvastatin'));
  await userEvent.click(simvastatin.getByRole('button', { name: 'Why, and the evidence' }));
  // Layer 1 and the evidence each offer the link, as in an ordinary build.
  expect(simvastatin.getAllByRole('link', { name: DECISION_WORDS.recordHere })).toHaveLength(2);
  expect(simvastatin.queryByRole('button', { name: DECISION_WORDS.record })).not.toBeInTheDocument();
});

it("says once, under the drug's name, when a result on the row was made with the signed, real knowledge (K2c)", async () => {
  serve(withSignedSimvastatin);
  await show();
  expect(within(row('simvastatin')).getAllByText(SIGNED_KNOWLEDGE_LABEL)).toHaveLength(1);
  // a row whose results carry no scope, or another one, says nothing of the kind
  expect(within(row('sertraline')).queryByText(SIGNED_KNOWLEDGE_LABEL)).not.toBeInTheDocument();
  cleanup();
  serve({ ...withSignedSimvastatin, medications: [{ ...reviewCheck, results: reviewCheck.results.map((item) => ({ ...item, scope: 'synthetic-patient' })) }] });
  render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  expect(await screen.findByRole('article', { name: 'simvastatin' })).toBeInTheDocument();
  expect(screen.queryByText(SIGNED_KNOWLEDGE_LABEL)).not.toBeInTheDocument();
});

it('the signed fixture is a valid profile response', () => {
  expect(() => genomicProfileDtoSchema.parse(withSignedSimvastatin)).not.toThrow();
});

// docs/design/plans/patient-page-identity-outage.md, B-D3: while the patient's identity could not be read, the link to the held results is not offered.
it('does not offer "Record a decision" while the patient page holds recording, and still shows the evidence', async () => {
  render(
    <RecordingHeldContext.Provider value={true}>
      <Profile patientId={PATIENT} />
    </RecordingHeldContext.Provider>,
    { wrapper: MemoryRouter },
  );
  await screen.findByText('1 of 4 current medications has guidance to review');
  const simvastatin = within(row('simvastatin'));
  await userEvent.click(simvastatin.getByRole('button', { name: 'Why, and the evidence' }));
  expect(simvastatin.getAllByRole('heading', { name: 'The evidence' }).length).toBeGreaterThan(0);
  expect(simvastatin.queryByRole('link', { name: DECISION_WORDS.recordHere })).not.toBeInTheDocument();
  expect(simvastatin.queryByRole('button', { name: DECISION_WORDS.record })).not.toBeInTheDocument();
});

// Spec 045 slice N4: the drug being checked as a modifier. An invented list; no drug here is listed against anything real.
const candidateSource: CandidateNotice['source'] = {
  listId: 'syn-modifiers',
  source: 'Synthetic modifier table',
  sourceVersion: '2026-01',
  sourceUrl: 'https://synthetic.invalid/modifiers',
  table: 'Table S2',
  row: null,
};
function candidate(affected: CandidateNotice['affected'], effect: CandidateNotice['effect'] = 'inhibitor', strength: CandidateNotice['strength'] = 'strong'): CandidateNotice {
  return { kind: 'candidate-modifier', gene: 'GENEA', effect, strength, affected, source: candidateSource };
}
const sertralineAffected = { rxcui: SERTRALINE, name: 'sertraline', self: false };
const clopidogrelAffected = { rxcui: CLOPIDOGREL, name: 'clopidogrel', self: false };
const selfAffected = { rxcui: SIMVASTATIN, name: null, self: true };
const checkedWith = (notices: CandidateNotice[]): GenomicProfileDto => ({
  ...profile,
  modifierLists: { loaded: true },
  check: { ...reviewCheck, name: null, candidateNotices: notices },
});
/** Checks simvastatin (by its brand) before prescribing, with the given candidate notices on the answer, and returns its row. */
const checkDrug = async (notices: CandidateNotice[]) => {
  auth.apiFetch.mockImplementation(async (path: string) => {
    if (path.includes('/medications/drugs/search')) {
      const q = new URL(path, 'http://synthetic').searchParams.get('q') ?? '';
      return json({ list: DRUG_LIST, items: DRUG_SEARCH[q] ?? [] });
    }
    const resolved = path.match(/\/medications\/drugs\/([0-9]+)$/);
    if (resolved) {
      const item = Object.values(DRUG_SEARCH)
        .flat()
        .find((candidate) => candidate.rxcui === resolved[1]);
      return item ? json({ list: DRUG_LIST, item }) : json({ message: 'Drug not found in the verified list.' }, 404);
    }
    const rxcui = new URL(path, 'http://synthetic').searchParams.get('rxcui');
    return json(rxcui === null ? profile : checkedWith(notices));
  });
  await show();
  const check = within(screen.getByRole('heading', { name: 'Check a drug before prescribing' }).parentElement!);
  await userEvent.type(check.getByRole('combobox', { name: 'Drug' }), 'zocor');
  await userEvent.click(await check.findByRole('option', { name: /Zocor/ }));
  return within(await check.findByRole('article', { name: 'simvastatin' }));
};
const othersEnd = 'which this patient takes, is based on GENEA and does not take this into account.';

it('the N4 fixture is a valid profile response', () => {
  expect(() => genomicProfileDtoSchema.parse(checkedWith([candidate([sertralineAffected, clopidogrelAffected, selfAffected])]))).not.toThrow();
});

it('says on the drug being checked which current guidance rests on a gene it changes, in everyday words', async () => {
  const answer = await checkDrug([candidate([sertralineAffected])]);
  expect(answer.getByText(CANDIDATE_WORDS.lead)).toBeInTheDocument();
  expect(answer.getByText(`Simvastatin strongly lowers GENEA activity. The guidance for sertraline, ${othersEnd}`)).toBeInTheDocument();
  // the current medications' own rows are unchanged (N4-D2)
  for (const name of ['sertraline', 'clopidogrel']) expect(within(row(name)).queryByText(CANDIDATE_WORDS.lead)).not.toBeInTheDocument();
});

it("names several current medications in the order sent, and says when the drug's own guidance rests on the gene too", async () => {
  const answer = await checkDrug([candidate([sertralineAffected, clopidogrelAffected, selfAffected])]);
  const several = `Simvastatin strongly lowers GENEA activity. The guidance for sertraline and clopidogrel, ${othersEnd}`;
  const selfToo = 'Its own guidance above is based on GENEA as well, and does not take this into account either.';
  expect(answer.getByText(`${several} ${selfToo}`)).toBeInTheDocument();
});

it('says "raises" and "moderately" for a moderate inducer, and speaks of the drug\'s own guidance alone when only it is affected', async () => {
  const answer = await checkDrug([candidate([selfAffected], 'inducer', 'moderate')]);
  expect(answer.getByText('Simvastatin moderately raises GENEA activity. Its own guidance above is based on GENEA and does not take this into account.')).toBeInTheDocument();
});

it("puts the source's own terms and where the list says it under the drug's evidence (PN-7)", async () => {
  const answer = await checkDrug([candidate([sertralineAffected])]);
  expect(answer.queryByText('Simvastatin: listed as a strong inhibitor of GENEA.')).not.toBeInTheDocument();
  await userEvent.click(answer.getByRole('button', { name: 'Why, and the evidence' }));
  expect(answer.getByText('Simvastatin: listed as a strong inhibitor of GENEA.')).toBeInTheDocument();
  expect(answer.getByText('Source: Synthetic modifier table, version 2026-01, Table S2.')).toBeInTheDocument();
});

it('says nothing of the kind when the check carries no candidate notice', async () => {
  const answer = await checkDrug([]);
  expect(answer.queryByText(CANDIDATE_WORDS.lead)).not.toBeInTheDocument();
});

it('never reassures in the N4 notice (PN-5)', async () => {
  const answer = await checkDrug([candidate([sertralineAffected, selfAffected])]);
  await userEvent.click(answer.getByRole('button', { name: 'Why, and the evidence' }));
  const text = document.body.textContent!.split(NOT_SAFE_SENTENCE).join(' ');
  expect(text).not.toMatch(/\bsafe\b|no interaction|not affected|\bnone\b/i);
});

it('copies a deterministic verified PGx basis summary with inline Copied confirmation and status announcement (Slice 4)', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  serve(profile);
  await show();
  const simvastatin = within(row('simvastatin'));
  await userEvent.click(simvastatin.getByRole('button', { name: 'Copy the evidence for this drug' }));
  expect(writeText).toHaveBeenCalledTimes(1);
  const copied = writeText.mock.calls[0][0] as string;
  expect(copied).toContain('simvastatin');
  expect(copied).toContain('Recommendation');
  expect(copied).toContain('GENEA: Synthetic Poor');
  expect(copied).toContain('[Synthetic recommendation text]');
  expect(copied).toContain('Not approved for clinical use.');
  expect(simvastatin.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(simvastatin.getByRole('status')).toHaveTextContent('Evidence for this drug copied.');
});

it('dispatches contextual Help articles from Learn why triggers and Glossary handoff (Slice 3)', async () => {
  const { onOpenHelp } = await import('@/lib/helpEvents');
  const requested: Array<string | undefined> = [];
  const off = onOpenHelp((articleId) => requested.push(articleId));
  try {
    serve(withNotices());
    await show();

    await userEvent.click(within(row('sertraline')).getByRole('button', { name: 'Learn why this result is held' }));
    await userEvent.click(within(row('simvastatin')).getAllByRole('button', { name: "Learn why another medication can change a gene's effect" })[0]);

    // Glossary -> Help handoff closes the glossary drawer and requests the related help article.
    // The check row's word is now the outcome badge (C2/C3/M3), so the held entry is opened from the glossary list.
    await userEvent.click(screen.getAllByRole('button', { name: GLOSSARY_WORDS.listTitle })[0]!);
    await userEvent.click(drawer().getByRole('button', { name: 'On hold: needs review' }));
    const glossary = screen.getByRole('dialog', { name: 'On hold: needs review' });
    await userEvent.click(within(glossary).getByRole('button', { name: 'Ask for help about this' }));
    expect(document.getElementById('genomic-glossary')).not.toHaveAttribute('open');

    expect(requested).toEqual(['held-results', 'phenoconversion-notice', 'held-results']);
  } finally {
    off();
  }
});

it('the genes view counts panel coverage, cross-references drugs, and passes safety wording and axe checks (Spec 056 Slice 2)', async () => {
  const { axe } = await import('vitest-axe');
  const withClassProfile: GenomicProfileDto = {
    ...withNotices(),
    classComparisons: [
      {
        id: 'statins',
        label: 'Statins (HMG-CoA reductase inhibitors)',
        atcPrefix: 'C10AA',
        sourceCitation: 'WHO ATC C10AA',
        activeMedicationRxcuis: [SIMVASTATIN],
        peers: [
          {
            rxcui: SIMVASTATIN,
            name: 'simvastatin',
            displayName: 'simvastatin',
            isActiveMedication: true,
            evaluatedInStoredReports: true,
            check: reviewCheck,
            genes: ['GENEA'],
          },
          {
            rxcui: '83367',
            name: 'atorvastatin',
            displayName: 'atorvastatin',
            isActiveMedication: false,
            evaluatedInStoredReports: true,
            check: {
              rxcui: '83367',
              name: null,
              word: 'no-recommendation',
              knowledgeChanged: false,
              conflict: false,
              results: [result('55555555-5555-4555-8555-555555555559', 'abstained', ['GENEA'])],
            },
            genes: ['GENEA'],
          },
        ],
      },
    ],
  };
  serve(withClassProfile);
  const { container } = render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  await screen.findByText('1 of 4 current medications has guidance to review');

  const coverage = genes();
  expect(coverage.getByText('Panel coverage summary')).toBeInTheDocument();
  expect(coverage.getByText(/Resolved in reports:\s*1/)).toBeInTheDocument();
  expect(coverage.getByText(/Report disagreements:\s*1/)).toBeInTheDocument();
  expect(coverage.getByText(/Not tested:\s*1/)).toBeInTheDocument();

  // GENEA shows active medication simvastatin and evaluated class peer atorvastatin.
  const geneA = within(coverage.getByRole('region', { name: 'GENEA' }));
  expect(geneA.getByText('simvastatin — Recommendation')).toBeInTheDocument();
  expect(geneA.getByText('atorvastatin — Could not be evaluated')).toBeInTheDocument();

  // GENEC is Not tested and shows sertraline relying on it.
  const geneC = within(coverage.getByRole('region', { name: 'GENEC' }));
  expect(geneC.getByRole('button', { name: 'Not tested' })).toBeInTheDocument();
  expect(geneC.getByText('sertraline — On hold: needs review')).toBeInTheDocument();

  const text = document.body.textContent!.split(NOT_SAFE_SENTENCE).join(' ');
  expect(text).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i);
  expect(await axe(container)).toHaveNoViolations();
});

it('handles a realistic 20-medication profile cleanly in the genes view', async () => {
  const twentyMeds: GenomicProfileDto = {
    ...profile,
    medications: Array.from({ length: 20 }, (_, i) => ({
      rxcui: String(30000 + i),
      name: `syn-drug-${String(i + 1).padStart(2, '0')}`,
      word: i % 3 === 0 ? ('review' as const) : i % 3 === 1 ? ('held' as const) : ('no-recommendation' as const),
      knowledgeChanged: false,
      conflict: false,
      results: [result(`55555555-5555-4555-8555-5555555556${String(i).padStart(2, '0')}`, i % 3 === 0 ? 'shown' : 'held', ['GENEA'])],
    })),
  };
  serve(twentyMeds);
  render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  await screen.findByText('7 of 20 current medications have guidance to review');
  const geneA = within(genes().getByRole('region', { name: 'GENEA' }));
  expect(geneA.getByText('syn-drug-01 — Recommendation')).toBeInTheDocument();
  expect(geneA.getByText('syn-drug-20 — On hold: needs review')).toBeInTheDocument();
});

it('renders the empty-gene state cleanly in the genes view', async () => {
  serve({ ...profile, genes: [], medications: [] });
  render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  await screen.findAllByText('No active medications are recorded on this chart.');
  expect(genes().getByText('No confirmed report includes a gene result for this patient.')).toBeInTheDocument();
});

it('renders By clinical class comparison matrix with active meds, unevaluated peers, untested gaps, candidate notices, copy basis, and zero axe/wording violations (Spec 056 Slice 3)', async () => {
  const { axe } = await import('vitest-axe');
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  const matrixProfile: GenomicProfileDto = {
    ...withNotices(),
    classComparisons: [
      {
        id: 'statins',
        label: 'Statins (HMG-CoA reductase inhibitors)',
        atcPrefix: 'C10AA',
        sourceCitation: 'WHO ATC C10AA; CPIC Statins Guideline (2022)',
        activeMedicationRxcuis: [SIMVASTATIN],
        peers: [
          {
            rxcui: SIMVASTATIN,
            name: 'simvastatin',
            displayName: 'simvastatin',
            isActiveMedication: true,
            evaluatedInStoredReports: true,
            check: reviewCheck,
            genes: ['GENEA'],
          },
          {
            rxcui: '301542',
            name: 'rosuvastatin',
            displayName: 'rosuvastatin',
            isActiveMedication: false,
            evaluatedInStoredReports: false,
            check: null,
            genes: ['GENEA', 'ABCG2'],
            candidateNotices: [candidate([sertralineAffected])],
          },
        ],
      },
      {
        id: 'opioids',
        label: 'Opioid analgesics',
        atcPrefix: 'N02A',
        sourceCitation: 'WHO ATC N02A; CPIC Opioids Guideline (2021)',
        activeMedicationRxcuis: [],
        peers: [
          {
            rxcui: '2670',
            name: 'codeine',
            displayName: 'codeine',
            isActiveMedication: false,
            evaluatedInStoredReports: false,
            check: null,
            genes: ['CYP2D6'],
          },
        ],
      },
    ],
  };

  serve(matrixProfile);
  const { container } = render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  await screen.findByText('1 of 4 current medications has guidance to review');

  const matrix = await openPart('By clinical class');

  expect(matrix.getByText('Compare medications by clinical class')).toBeInTheDocument();
  expect(matrix.getByText(/WHO ATC C10AA/)).toBeInTheDocument();

  // Active peer row: simvastatin with Current medication badge, Recommendation, and Copy the evidence for this drug.
  const simvastatinPeer = within(matrix.getByRole('article', { name: 'simvastatin' }));
  expect(simvastatinPeer.getByText('Current medication')).toBeInTheDocument();
  expect(simvastatinPeer.getByText('Recommendation')).toBeInTheDocument();
  await userEvent.click(simvastatinPeer.getByRole('button', { name: 'Copy the evidence for this drug' }));
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText.mock.calls[0][0]).toContain('simvastatin');

  // Unevaluated peer row: rosuvastatin with Not evaluated, ABCG2 Not tested gap, and Spec 045 candidate notice.
  const rosuvastatinPeer = within(matrix.getByRole('article', { name: 'rosuvastatin' }));
  expect(rosuvastatinPeer.getByText('Class peer')).toBeInTheDocument();
  expect(rosuvastatinPeer.getByText('Not evaluated in stored reports')).toBeInTheDocument();
  expect(rosuvastatinPeer.getByText(/ABCG2/)).toBeInTheDocument();
  expect(rosuvastatinPeer.getByRole('button', { name: 'Not tested' })).toBeInTheDocument();
  expect(rosuvastatinPeer.getByText(CANDIDATE_WORDS.lead)).toBeInTheDocument();

  // Expandable "Explore other clinical classes" lets clinician inspect Opioid analgesics.
  await userEvent.click(matrix.getByRole('button', { name: /Explore other clinical classes/ }));
  await userEvent.click(matrix.getByRole('button', { name: /Opioid analgesics/ }));
  expect(matrix.getByRole('article', { name: 'codeine' })).toBeInTheDocument();

  const text = document.body.textContent!.split(NOT_SAFE_SENTENCE).join(' ');
  expect(text).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best|none)\b/i);
  expect(await axe(container)).toHaveNoViolations();
});

it('simulates stopping and adding modifiers in the What-if sandbox, renders before/after diffs, copies hypothetical summary, and passes safety wording and axe checks (Spec 064 Slice 2)', async () => {
  const { axe } = await import('vitest-axe');
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  const requestedUrls: string[] = [];
  const baseWithMods = withNotices();
  const FLUVOXAMINE = '42355';
  const addedNotice: ContextNotice = {
    kind: 'gene-modifier',
    gene: 'GENEA',
    medication: { rxcui: FLUVOXAMINE, name: 'fluvoxamine', startRecorded: false },
    effect: 'inhibitor',
    strength: 'strong',
    source: {
      listId: 'syn-fda-list',
      source: 'Synthetic modifier table',
      sourceVersion: '2026-01',
      sourceUrl: 'https://example.invalid/modifiers',
      table: 'Table S2',
      row: null,
    },
  };
  const removedNotice = baseWithMods.genes[0]!.contextNotices![0]!;

  auth.apiFetch.mockImplementation(async (path: string) => {
    requestedUrls.push(path);
    if (path.includes('/medications/drugs/search')) {
      const q = new URL(path, 'http://synthetic').searchParams.get('q') ?? '';
      return json({ list: DRUG_LIST, items: DRUG_SEARCH[q] ?? [] });
    }
    if (path.endsWith('/medications/drugs')) return json({ list: DRUG_LIST });
    const url = new URL(path, 'http://synthetic');
    const addParam = url.searchParams.get('addRxcui');
    const stopParam = url.searchParams.get('stopRxcui');
    if (!addParam && !stopParam) return json(baseWithMods);
    return json({
      ...baseWithMods,
      simulation: {
        addedRxcuis: addParam ? addParam.split(',') : [],
        stoppedRxcuis: stopParam ? stopParam.split(',') : [],
        geneDiffs: [
          {
            gene: 'GENEA',
            addedNotices: addParam ? [addedNotice] : [],
            removedNotices: stopParam ? [removedNotice] : [],
            remainingNotices: [],
          },
        ],
        medicationDiffs: [
          {
            rxcui: SIMVASTATIN,
            name: 'simvastatin',
            scenarioState: stopParam?.includes(SIMVASTATIN) ? 'simulated-stop' : 'active',
            word: 'review',
            addedNotices: addParam && !stopParam?.includes(SIMVASTATIN) ? [addedNotice] : [],
            removedNotices: stopParam ? [removedNotice] : [],
            remainingNotices: [],
          },
          ...(addParam
            ? [
                {
                  rxcui: FLUVOXAMINE,
                  name: 'fluvoxamine',
                  scenarioState: 'simulated-add' as const,
                  word: 'no-guideline-loaded' as const,
                  addedNotices: [addedNotice],
                  removedNotices: [],
                  remainingNotices: [],
                },
              ]
            : []),
        ],
      },
    });
  });

  const { container } = render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
  await screen.findByText('1 of 4 current medications has guidance to review');

  const sandbox = await openPart('What-if sandbox (simulation)');

  expect(sandbox.getByText(/Hypothetical scenario only/)).toBeInTheDocument();

  // Simulate stopping simvastatin.
  await userEvent.click(sandbox.getByRole('button', { name: /Simulate stopping simvastatin/i }));
  expect(await sandbox.findByText('Modifier notices removed in this hypothetical scenario')).toBeInTheDocument();

  // Add candidate fluvoxamine via DrugPicker.
  await userEvent.type(sandbox.getByRole('combobox', { name: 'Drug' }), 'fluvoxamine');
  await userEvent.click(await sandbox.findByRole('option', { name: /^fluvoxamine$/i }));

  expect(await sandbox.findByText('New modifier notices introduced in this scenario')).toBeInTheDocument();
  expect(requestedUrls.some((u) => u.includes(`stopRxcui=${SIMVASTATIN}`) && u.includes(`addRxcui=${FLUVOXAMINE}`))).toBe(true);

  // Copy hypothetical summary.
  await userEvent.click(sandbox.getByRole('button', { name: 'Copy hypothetical summary' }));
  expect(writeText).toHaveBeenCalledTimes(1);
  const copied = writeText.mock.calls[0][0] as string;
  expect(copied).toContain('Hypothetical scenario — not saved.');
  expect(copied).toContain('Not approved for clinical use.');
  expect(copied).toContain('GENEA');

  // Safety wording & a11y checks.
  const text = document.body.textContent!.split(NOT_SAFE_SENTENCE).join(' ');
  expect(text).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best|none|improved)\b/i);
  expect(await axe(container)).toHaveNoViolations();

  // Reset clears the scenario.
  await userEvent.click(sandbox.getByRole('button', { name: 'Reset scenario' }));
  expect(sandbox.queryByText('New modifier notices introduced in this scenario')).not.toBeInTheDocument();
});

// Specs/066 5.2 and 5.3: the list and the one open medicine.
describe('the medicine list', () => {
  it('says what matters about every medicine before any is opened (CW-4)', async () => {
    serve(withNotices());
    await show();
    const said = (name: string) => list().getByRole('button', { name: (accessible) => accessible.startsWith(name) });
    expect(said('simvastatin')).toHaveTextContent(`${LIST_WORDS.canChange}. ${LIST_WORDS.changed}.`);
    expect(said('sertraline')).toHaveTextContent(`${LIST_WORDS.disagree}.`);
    expect(said('sertraline').closest('ul')).toHaveAccessibleName('On hold: needs review');
    // control: a medicine with nothing to say has only its name
    expect(said('clopidogrel')).toHaveTextContent(/^clopidogrel$/);
  });

  it('opens the first medicine of the first group, then the one chosen, one at a time', async () => {
    await show();
    expect(screen.getByRole('article', { name: 'simvastatin' })).toBeVisible();
    await userEvent.click(list().getByRole('button', { name: /^clopidogrel/ }));
    expect(screen.getByRole('article', { name: 'clopidogrel' })).toBeVisible();
    expect(screen.queryByRole('article', { name: 'simvastatin' })).not.toBeInTheDocument();
    expect(list().getByRole('button', { name: /^clopidogrel/ })).toHaveAttribute('aria-current', 'true');
  });

  const uncovered = (count: number): GenomicProfileDto => ({
    ...profile,
    medications: [
      reviewCheck,
      ...Array.from({ length: count }, (_, i) => ({
        rxcui: String(40000 + i),
        name: `syn-uncovered-${i + 1}`,
        word: 'no-guideline-loaded' as const,
        knowledgeChanged: false,
        conflict: false,
        results: [],
        // the last one can change a gene's effect: that is never behind "Show more"
        ...(i === count - 1 ? { contextNotices: [sertralineLowers] } : {}),
      })),
    ],
  });

  it('keeps the count, the not-safe sentence and any notice in view while a long no-guideline group is short (CW-2, CW-4)', async () => {
    serve(uncovered(8));
    render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
    expect(await screen.findByRole('heading', { name: 'No guideline for 8 drugs' })).toBeVisible();
    expect(list().getByText(NOT_SAFE_SENTENCE)).toBeVisible();
    expect(list().getByText(NO_GUIDANCE_MARKER)).toBeVisible();
    expect(list().queryByRole('button', { name: 'syn-uncovered-6' })).not.toBeInTheDocument();
    expect(list().getByRole('button', { name: /^syn-uncovered-8 A medication can change this/ })).toBeVisible();
    await userEvent.click(list().getByRole('button', { name: 'Show 2 more' }));
    expect(list().getByRole('button', { name: 'syn-uncovered-6' })).toBeVisible();
    expect(list().getByRole('button', { name: 'syn-uncovered-7' })).toBeVisible();
  });

  it('gives a result that could not be evaluated its own group, not "the guideline gives no recommendation"', async () => {
    serve({
      ...profile,
      medications: [
        reviewCheck,
        {
          rxcui: '40100',
          name: 'syn-abstained',
          word: 'no-recommendation',
          knowledgeChanged: false,
          conflict: false,
          results: [result('55555555-5555-4555-8555-555555555570', 'abstained', ['GENEA'])],
        },
      ],
    });
    render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
    const abstained = await screen.findByRole('button', { name: 'syn-abstained' });
    expect(abstained.closest('ul')).toHaveAccessibleName('Could not be evaluated');
    expect(screen.queryByRole('heading', { name: 'The guideline gives no recommendation for this case' })).not.toBeInTheDocument();
  });

  it('with two recommendations and a hold, says so on the row and in the medicine, offers each decision apart and chooses none', async () => {
    const second = result('55555555-5555-4555-8555-555555555571', 'shown', ['GENEB'], { recommendationText: '[Second synthetic text]', strength: 'Moderate' });
    const heldToo = result('55555555-5555-4555-8555-555555555572', 'held', ['GENEB'], { reasonCode: HELD_REASON });
    serve({ ...profile, medications: [{ ...reviewCheck, results: [...reviewCheck.results, second, heldToo] }] });
    render(<Profile patientId={PATIENT} />, { wrapper: MemoryRouter });
    expect(await screen.findByRole('button', { name: /^simvastatin/ })).toHaveTextContent(LIST_WORDS.alsoHeld);
    const open = within(row('simvastatin'));
    expect(open.getByText(`${LIST_WORDS.alsoHeld}.`)).toBeVisible();
    expect(open.getByText(LIST_WORDS.chooseResult)).toBeVisible();
    expect(open.getAllByRole('link', { name: /^Record a decision/ }).map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [`${DECISION_WORDS.recordHere} (1 of 2)`, '/?result=55555555-5555-4555-8555-555555555551'],
      [`${DECISION_WORDS.recordHere} (2 of 2)`, '/?result=55555555-5555-4555-8555-555555555571'],
    ]);
  });

  it('offers no decision on a medicine that is held or has no recommendation', async () => {
    await show();
    for (const name of ['sertraline', 'clopidogrel']) expect(within(row(name)).queryByRole('link', { name: /^Record a decision/ })).not.toBeInTheDocument();
  });

  it('"Simulate stopping this" opens the sandbox with that medicine stopped', async () => {
    await show();
    await userEvent.click(within(row('simvastatin')).getByRole('button', { name: /^Simulate stopping this/ }));
    const button = screen.getByRole('button', { name: 'What-if sandbox (simulation)' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveFocus();
    await waitFor(() => expect((auth.apiFetch.mock.calls as [string][]).some(([path]) => path.includes(`stopRxcui=${SIMVASTATIN}`))).toBe(true));
  });

  it('on a small screen shows one at a time: the medicine takes focus, and "All medications" returns it to its row', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await show();
    await userEvent.click(list().getByRole('button', { name: /^sertraline/ }));
    expect(screen.getByRole('heading', { name: 'sertraline' })).toHaveFocus();
    expect(document.querySelector(`[aria-label="${LIST_WORDS.regionLabel}"]`)).toHaveClass('hidden');
    await userEvent.click(screen.getByRole('button', { name: LIST_WORDS.back }));
    expect(list().getByRole('button', { name: /^sertraline/ })).toHaveFocus();
    expect(screen.getByRole('region', { name: LIST_WORDS.regionLabel })).not.toHaveClass('hidden');
    vi.unstubAllGlobals();
  });
});

describe('Prescribing review', () => {
  const compare = async (name: string) => {
    await userEvent.click(within(row(name)).getByRole('button', { name: /Compare alternatives|Prescribing checklist/ }));
    return within(screen.getByRole('region', { name: 'Prescribing review' }));
  };

  it('compares only same-class options, scopes answers to the selected option and keeps the current result as the only decision target', async () => {
    const peer = {
      rxcui: '301542',
      name: 'rosuvastatin',
      displayName: 'rosuvastatin',
      isActiveMedication: false,
      evaluatedInStoredReports: false,
      check: null,
      genes: ['GENEA', 'GENEX'],
    };
    const held = { ...profile.medications[1]!, rxcui: '83367', name: null };
    serve({
      ...profile,
      classComparisons: [
        {
          id: 'statins',
          label: 'Statins',
          sourceCitation: 'Synthetic source',
          activeMedicationRxcuis: [SIMVASTATIN],
          peers: [
            { ...peer, rxcui: SIMVASTATIN, displayName: 'simvastatin', isActiveMedication: true, check: reviewCheck, evaluatedInStoredReports: true },
            peer,
            { ...peer, rxcui: held.rxcui, displayName: 'atorvastatin', check: held, evaluatedInStoredReports: true },
            { ...peer, rxcui: SERTRALINE, displayName: 'Already active', isActiveMedication: true },
          ],
        },
      ],
    });
    render(<Profile patientId={PATIENT} showResults />, { wrapper: MemoryRouter });
    await screen.findByText('1 of 4 current medications has guidance to review');
    const panel = await compare('simvastatin');
    expect(panel.queryByText('Already active')).toBeNull();
    expect(panel.getByRole('link', { name: DECISION_WORDS.recordHere })).toHaveAttribute('href', '/?result=' + reviewCheck.results[0]!.resultId);
    await userEvent.click(panel.getByRole('button', { name: /rosuvastatin/ }));
    expect(panel.getByText('Not evaluated in stored reports')).toBeVisible();
    expect(panel.getByText(/GENEX:/)).toBeVisible();
    const prompt = panel.getByText(/Confirm the reason for considering rosuvastatin/);
    expect(prompt).not.toBeVisible();
    await userEvent.click(panel.getByText('What to check'));
    expect(prompt).toBeVisible();
    await userEvent.click(panel.getByText('What to check'));
    expect(panel.getByText(/Missing or unresolved gene findings: GENEX/)).toBeVisible();
    await userEvent.click(panel.getAllByRole('checkbox')[0]!);
    expect(panel.getAllByRole('checkbox')[0]).toBeChecked();
    await userEvent.click(panel.getByRole('button', { name: /atorvastatin/ }));
    expect(panel.getAllByRole('checkbox')[0]).not.toBeChecked();
    const alternative = within(panel.getByRole('article', { name: 'atorvastatin' }));
    await userEvent.click(alternative.getByRole('button', { name: 'Why, and the evidence' }));
    expect(alternative.queryByRole('link', { name: DECISION_WORDS.recordHere })).toBeNull();
    expect(panel.getByRole('link', { name: DECISION_WORDS.recordHere })).toHaveAttribute('href', '/?result=' + reviewCheck.results[0]!.resultId);
    await userEvent.click(panel.getByRole('button', { name: 'Back to medication' }));
    expect(screen.getByRole('button', { name: 'Compare alternatives' })).toHaveFocus();
  });

  it('keeps holds in effect after every advisory item is reviewed and clears the checklist on exit', async () => {
    serve(profile);
    render(<Profile patientId={PATIENT} showResults />, { wrapper: MemoryRouter });
    await screen.findByText('1 of 4 current medications has guidance to review');
    const panel = await compare('sertraline');
    for (const check of panel.getAllByRole('checkbox')) await userEvent.click(check);
    await userEvent.click(panel.getByRole('button', { name: 'Why, and the evidence' }));
    expect(panel.queryByRole('link', { name: DECISION_WORDS.recordHere })).toBeNull();
    expect(panel.getByText(/No other medication/)).toBeVisible();
    await userEvent.click(panel.getByRole('button', { name: 'Back to medication' }));
    const other = await compare('simvastatin');
    expect(other.getAllByRole('checkbox').every((box) => !(box as HTMLInputElement).checked)).toBe(true);
  });
  it('drops answers on tab exit and patient changes, and keeps recording unavailable during an identity hold', async () => {
    const chart = (data: GenomicProfileDto, visible = true) => (
      <RecordingHeldContext.Provider value={true}>
        <GenomicGlossary>
          <GenomicProfileSection
            patientId={data.patientId}
            showResults
            visible={visible}
            state={{ read: { kind: 'loaded', profile: data }, failed: false, retry: vi.fn(), refresh: vi.fn() }}
          />
        </GenomicGlossary>
      </RecordingHeldContext.Provider>
    );
    const { rerender } = render(chart(profile), { wrapper: MemoryRouter });
    const panel = await compare('simvastatin');
    await userEvent.click(panel.getAllByRole('checkbox')[0]!);
    expect(panel.queryByRole('link', { name: DECISION_WORDS.recordHere })).toBeNull();
    rerender(chart(profile, false));
    rerender(chart(profile));
    const again = await compare('simvastatin');
    expect(again.getByText('0 of 4 reviewed')).toBeVisible();
    await userEvent.click(again.getAllByRole('checkbox')[1]!);
    rerender(chart({ ...profile, patientId: '22222222-2222-4222-8222-222222222223' }));
    const other = await compare('simvastatin');
    expect(other.getByText('0 of 4 reviewed')).toBeVisible();
    await userEvent.click(other.getByRole('button', { name: 'Why, and the evidence' }));
    expect(other.queryByRole('link', { name: DECISION_WORDS.recordHere })).toBeNull();
  });
});
