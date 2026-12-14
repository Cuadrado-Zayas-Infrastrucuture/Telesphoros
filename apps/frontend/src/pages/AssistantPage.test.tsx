import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import type { Role } from '@telesphoros/shared-types';
import { articlesFor, HELP_EN } from '@telesphoros/help-content';
import { AssistantProvider, HELP_EXCHANGE_LIMIT, type AssistantState } from '@/components/help/AssistantProvider';
import { setAppLanguage } from '@/lib/appLanguage';
import { MODEL_LABEL, modelMayAnswer } from '@/lib/assistantModel';
import { requestOpenHelp } from '@/lib/helpEvents';
import { HELP_WORDS } from '@/lib/helpWords';
import AssistantPage, { HELP_QUESTION_LIMIT } from './AssistantPage';

// Spec 053 slice C1b: Help, made the assistance page (AI-D1 to AI-D3). The drawer's cases (spec 051 slice H2, spec 053 slice C1, UI slice 3)
// are carried over one by one; the articles are the real signed ones (2026-12-14). Hand-written expectations from plan-slice-c1b.md sections 3 to 6.
const titleOf = (id: string) => HELP_EN.articles.find((item) => item.id === id)!.title;
const page = () => within(screen.getByRole('main'));
const box = () => page().getByRole('textbox', { name: HELP_WORDS.ask });
const conversation = () => within(page().getByRole('log', { name: HELP_WORDS.conversation }));
const asked = () => conversation().queryAllByRole('listitem', { name: HELP_WORDS.you });
const answers = () => conversation().getAllByRole('listitem', { name: HELP_WORDS.helpSays });
const lastAnswer = () => within(answers().at(-1)!);
const PATIENT = '/patients/0f8fad5b-d9cb-469f-a165-70867728950e';

vi.mock('@/auth/AuthProvider', async (original) => {
  const actual = await original<typeof import('@/auth/AuthProvider')>();
  return { ...actual, useAuth: () => mockAuth };
});
// Spec 053 C4c: the rule for asking the server is mocked off unless a test says otherwise, so these curated-rendering cases do not
// depend on the articles' signing state (signed 2026-12-14, which would otherwise let a good match call the route). The real rule
// is held in assistantModel.test.ts.
vi.mock('@/lib/assistantModel', async (original) => {
  const actual = await original<typeof import('@/lib/assistantModel')>();
  return { ...actual, modelMayAnswer: vi.fn(() => false) };
});
const apiFetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
let mockAuth: { roles: Role[]; status: 'signedIn' | 'signedOut'; apiFetch: typeof apiFetch; preferredName?: string | null } = { roles: ['reader'], status: 'signedIn', apiFetch };

/** The page the test router shows elsewhere, to leave Help and come back. */
function Elsewhere() {
  return <p>{useLocation().pathname}</p>;
}

/** The page as the sidebar opens it: from `from`, with the conversation held above the routes. */
function show(from: string | undefined, roles: Role[], state: AssistantState = {}, preferredName: string | null = null) {
  mockAuth = { roles, status: 'signedIn', apiFetch, preferredName };
  const tree = (
    <MemoryRouter initialEntries={[{ pathname: '/assistant', state: { from, ...state } }]}>
      <AssistantProvider>
        <main>
          <Routes>
            <Route path="/assistant" element={<AssistantPage />} />
            <Route path="*" element={<Elsewhere />} />
          </Routes>
        </main>
      </AssistantProvider>
    </MemoryRouter>
  );
  return render(tree);
}

afterEach(() => {
  mockAuth = { roles: ['reader'], status: 'signedIn', apiFetch };
  apiFetch.mockReset();
  vi.mocked(modelMayAnswer).mockClear();
  vi.mocked(modelMayAnswer).mockReturnValue(false);
});

it('opens on the questions and articles for the page the person came from, before anything is asked', async () => {
  show('/workspace', ['reader']);
  expect(page().getByRole('heading', { level: 1, name: HELP_WORDS.title })).toBeVisible();
  expect(page().getByText(HELP_WORDS.intro)).toBeVisible();
  expect(page().queryByRole('log')).not.toBeInTheDocument();
  const list = within(page().getByRole('region', { name: HELP_WORDS.forThisPage }));
  expect(list.getByRole('button', { name: 'What does a held result mean?' })).toBeVisible();
  await userEvent.click(list.getByRole('button', { name: HELP_WORDS.moreForThisPage }));
  expect(list.getByRole('button', { name: titleOf('the-worklist') })).toBeVisible();
  // a reader does not read follow-ups and does not attach reports: neither the articles nor the questions about them
  for (const name of [titleOf('follow-ups'), titleOf('attach-a-report'), 'How do follow-ups work?', 'How do I attach a report?']) {
    expect(list.queryByRole('button', { name })).not.toBeInTheDocument();
  }
  expect(page().getByRole('link', { name: HELP_WORDS.backToHome })).toHaveAttribute('href', '/workspace');
});

// Slice C1c: the home chat's welcome and layout (plan-slice-c1c.md section 2), against the home chat before spec 052 RC1b.
it('welcomes as the home chat did: the mascot, the greeting by preferred name, the heading, and no Clear before anything is asked', () => {
  const { unmount } = show('/workspace', ['reader'], {}, 'Ana');
  expect(page().getByRole('img', { name: 'Telesphoros mascot in a teal cloak' })).toBeVisible();
  expect(page().getByText('Welcome, Ana.')).toBeVisible();
  expect(page().getByRole('heading', { level: 1 })).toHaveTextContent(HELP_WORDS.title);
  expect(page().queryByRole('button', { name: HELP_WORDS.clear })).not.toBeInTheDocument();
  unmount();
  show('/workspace', ['reader']);
  expect(page().getByText('Welcome.')).toBeVisible();
});

it('once asked: the welcome goes, the page keeps its level 1 heading for screen readers, the message shows no name, and Send is a round button', async () => {
  show('/workspace', ['reader'], {}, 'Ana');
  const send = page().getByRole('button', { name: HELP_WORDS.send });
  expect(send).toHaveAttribute('aria-disabled', 'true');
  expect(send).toHaveClass('rounded-full');
  await userEvent.type(box(), 'what is a held result');
  expect(send).toHaveAttribute('aria-disabled', 'false');
  await userEvent.click(send);
  expect(page().queryByText('Welcome, Ana.')).not.toBeInTheDocument();
  expect(page().queryByRole('img', { name: 'Telesphoros mascot in a teal cloak' })).not.toBeInTheDocument();
  const heading = page().getByRole('heading', { level: 1, name: HELP_WORDS.title });
  expect(heading).toHaveClass('sr-only');
  expect(asked()[0].textContent).toBe('what is a held result');
  expect(page().getByRole('button', { name: HELP_WORDS.clear })).toBeVisible();
});

// The founder, 2026-12-05: the box "looks too big", make it "smaller just like claude's" (plan-slice-c1c.md section 6).
it('keeps the box compact: one line at rest at the 16 px size, and Send drawn as a small circle inside its 44 px target', () => {
  show('/workspace', ['reader']);
  expect(box()).toHaveAttribute('rows', '1');
  expect(box()).toHaveClass('text-base');
  const send = page().getByRole('button', { name: HELP_WORDS.send });
  expect(send).toHaveClass('size-11', 'rounded-full');
  expect(send.firstElementChild).toHaveClass('size-8', 'rounded-full', 'bg-primary');
});

// The founder, 2026-12-05 ("Yes, do 1, 3, 4"): the welcome fits on one screen, and the article rows look like they open (plan-slice-c1c.md
// section 7). Then, as it still ran under the box: "Do A but make sure it doesn't look to crowded with text" (section 8): the questions are the
// list's first rows, an article a question opens is not listed again, and the rows are in the regular weight.
const forThisPageRows = () => within(within(page().getByRole('region', { name: HELP_WORDS.forThisPage })).getByRole('list')).getAllByRole('button');

it('shows 3 rows at first, the questions first, and "More for this page" shows the rest with the focus on the first row it added', async () => {
  show('/workspace', ['reader']);
  // A reader on the home page has one question of the page's own and the two every page falls back to (`helpPromptsFor`).
  expect(forThisPageRows().map((row) => row.textContent)).toEqual(['What does a held result mean?', 'What can AI assistance answer?', 'What can each role do?']);
  await userEvent.click(page().getByRole('button', { name: HELP_WORDS.moreForThisPage }));
  // The 3 questions, then the reader's articles for the home page less the 3 the questions open (held results, what it answers, the roles).
  expect(forThisPageRows()).toHaveLength(3 + articlesFor(HELP_EN.articles, 'worklist', ['reader']).length - 3);
  expect(forThisPageRows()[3]).toHaveTextContent(titleOf('the-worklist'));
  expect(forThisPageRows()[3]).toHaveFocus();
  expect(page().queryByRole('button', { name: HELP_WORDS.moreForThisPage })).not.toBeInTheDocument();
});

it("after the questions: the page's own articles, then those on every page, and never an article one of the questions already opens", async () => {
  const view = show('/workspace', ['clinician']);
  await userEvent.click(page().getByRole('button', { name: HELP_WORDS.moreForThisPage }));
  // Held results, attaching a report and follow-ups are each opened by a question above, so they are not listed again.
  expect(forThisPageRows().map((row) => row.textContent)).toEqual([
    'What does a held result mean?',
    'How do I attach a report?',
    'How do follow-ups work?',
    titleOf('the-worklist'),
    titleOf('find-or-add-a-patient'),
    titleOf('words-used-here'),
    titleOf('what-help-answers'),
    titleOf('how-answers-are-checked'),
    titleOf('roles'),
    titleOf('synthetic-data-only'),
    titleOf('policies'),
  ]);
  view.unmount();
  // Settings has two questions; the first opens the page's own article, the second the one about AI assistance, so the third row is the next.
  show('/settings', ['reader']);
  expect(forThisPageRows().map((row) => row.textContent)).toEqual(['How do my settings work?', 'What can AI assistance answer?', titleOf('how-answers-are-checked')]);
});

it('draws every row in the regular weight, ending in an arrow that screen readers skip, here and under an answer, so a row is named by its words alone', async () => {
  show('/workspace', ['reader']);
  for (const row of forThisPageRows()) {
    expect(row).toHaveClass('font-normal');
    expect(row.querySelector('svg.lucide-chevron-right')).toHaveAttribute('aria-hidden', 'true');
  }
  expect(page().getByRole('button', { name: 'What does a held result mean?' })).toBeVisible();
  await userEvent.type(box(), 'what is a held result{Enter}');
  const also = within(lastAnswer().getByRole('list', { name: HELP_WORDS.alsoInHelp })).getAllByRole('button');
  for (const row of also) {
    expect(row).toHaveClass('font-normal');
    expect(row.querySelector('svg.lucide-chevron-right')).toHaveAttribute('aria-hidden', 'true');
  }
});

it('goes back to the page it was opened from, and home when it was opened from nowhere it knows', () => {
  const { unmount } = show('/reports', ['clinician']);
  expect(page().getByRole('link', { name: HELP_WORDS.backTo('Reports') })).toHaveAttribute('href', '/reports');
  unmount();
  show(undefined, ['clinician']);
  expect(page().getByRole('link', { name: HELP_WORDS.backToHome })).toHaveAttribute('href', '/workspace');
  // No page, so no article: the list holds the two questions every page falls back to (`helpPromptsFor`), and nothing more (section 8).
  expect(forThisPageRows().map((row) => row.textContent)).toEqual(['What can AI assistance answer?', 'What can each role do?']);
  expect(page().queryByRole('button', { name: HELP_WORDS.moreForThisPage })).not.toBeInTheDocument();
});

it("Enter sends: the question shows as the person's message and the best article is quoted under it with its source line; the box empties and keeps the focus", async () => {
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'what is a held result{Enter}');
  expect(asked()).toHaveLength(1);
  expect(asked()[0]).toHaveTextContent('what is a held result');
  const quoted = within(lastAnswer().getByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('held-results')}` }));
  for (const paragraph of HELP_EN.articles.find((item) => item.id === 'held-results')!.body) expect(quoted.getByText(paragraph)).toBeVisible();
  expect(quoted.getByText('Reviewed and signed by Jan, Founder / Pharmacist, on 2026-12-14.')).toBeVisible();
  expect(lastAnswer().getByText(HELP_WORDS.source)).toBeVisible();
  expect(lastAnswer().getByText(HELP_WORDS.alsoInHelp)).toBeVisible();
  expect(box()).toHaveValue('');
  expect(box()).toHaveFocus();
});

// The founder, 2026-12-05 ("Yes, do 1, 3, 4"): the words above an article may not call it reviewed; only its foot says whether one
// was reviewed (AI-D2 as amended in plan-slice-c1b.md). The articles are signed now (2026-12-14), and the foot says by whom.
it('never calls the articles reviewed above the foot: the intro and the source line name the help articles, and only the foot says who signed one', async () => {
  show('/workspace', ['reader']);
  expect(page().getByText(HELP_WORDS.intro)).not.toHaveTextContent(/review/i);
  await userEvent.type(box(), 'what is a held result{Enter}');
  const source = lastAnswer().getByText(HELP_WORDS.source);
  expect(source).toHaveTextContent(/^From the help articles$/);
  expect(lastAnswer().getByText('Reviewed and signed by Jan, Founder / Pharmacist, on 2026-12-14.')).toBeVisible();
});

it('Shift+Enter starts a new line instead of sending; Send sends too; a blank box sends nothing', async () => {
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'held{Shift>}{Enter}{/Shift}result');
  expect(box()).toHaveValue('held\nresult');
  expect(page().queryByRole('log')).not.toBeInTheDocument();
  await userEvent.clear(box());
  await userEvent.type(box(), '   ');
  await userEvent.click(page().getByRole('button', { name: HELP_WORDS.send }));
  expect(page().queryByRole('log')).not.toBeInTheDocument();
  expect(box()).toHaveFocus();
  await userEvent.clear(box());
  await userEvent.type(box(), 'phenotype');
  await userEvent.click(page().getByRole('button', { name: HELP_WORDS.send }));
  expect(lastAnswer().getByRole('article', { name: `${HELP_WORDS.word}: Phenotype` })).toBeVisible();
  expect(box()).toHaveFocus();
});

it(`takes at most ${HELP_QUESTION_LIMIT} characters, what the server will take`, () => {
  show('/workspace', ['reader']);
  expect(box()).toHaveAttribute('maxlength', String(HELP_QUESTION_LIMIT));
});

it("quotes an article with its links to the app's screens", async () => {
  show('/workspace', ['clinician']);
  await userEvent.type(box(), 'overdue follow-up reminder{Enter}');
  expect(lastAnswer().getByRole('link', { name: 'Open Follow-ups' })).toHaveAttribute('href', '/follow-ups');
});

it('a chosen article joins the conversation with no message from the person, and the focus moves to it (C1-D1)', async () => {
  show('/workspace', ['clinician']);
  await userEvent.click(page().getByRole('button', { name: HELP_WORDS.moreForThisPage }));
  await userEvent.click(page().getByRole('button', { name: titleOf('the-worklist') }));
  expect(asked()).toHaveLength(0);
  const heading = lastAnswer().getByRole('heading', { name: `${HELP_WORDS.from}: ${titleOf('the-worklist')}` });
  expect(heading).toHaveFocus();
  await userEvent.type(box(), 'what is a held result{Enter}');
  await userEvent.click(within(lastAnswer().getByRole('list', { name: HELP_WORDS.alsoInHelp })).getAllByRole('button')[0]);
  expect(asked()).toHaveLength(1);
  expect(answers()).toHaveLength(3);
  expect(lastAnswer().getByRole('heading', { level: 3 })).toHaveFocus();
});

it('says when no article answers, and offers the closest instead of guessing', async () => {
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'zebra{Enter}');
  expect(lastAnswer().getByText(HELP_WORDS.weak)).toBeVisible();
  const closest = within(lastAnswer().getByRole('list', { name: HELP_WORDS.weak })).getAllByRole('button');
  expect(closest.length).toBeGreaterThan(0);
  expect(closest.length).toBeLessThanOrEqual(3);
  expect(lastAnswer().queryByRole('article')).not.toBeInTheDocument();
  expect(lastAnswer().getByText(HELP_WORDS.source)).toBeVisible();
});

it('refuses a question about a patient before searching: the fixed sentence, no article, and from a patient page the way back to their results', async () => {
  show(PATIENT, ['clinician']);
  expect(page().getByRole('link', { name: HELP_WORDS.backTo('the patient') })).toHaveAttribute('href', PATIENT);
  await userEvent.type(box(), 'can my patient take clopidogrel{Enter}');
  expect(lastAnswer().getByText(HELP_EN.refusal!.body)).toBeVisible();
  expect(lastAnswer().queryByRole('article')).not.toBeInTheDocument();
  expect(lastAnswer().getByRole('link', { name: HELP_WORDS.patientResults })).toHaveAttribute('href', `${PATIENT}#patient-results`);
});

it('refuses from any other page too, without a link to a patient', async () => {
  show('/workspace', ['clinician']);
  await userEvent.type(box(), 'dose for SYN-0042{Enter}');
  expect(lastAnswer().getByText(HELP_EN.refusal!.body)).toBeVisible();
  expect(lastAnswer().queryByRole('link', { name: HELP_WORDS.patientResults })).not.toBeInTheDocument();
});

it('keeps the conversation when the person leaves the page and comes back, and empties it on Clear (UI slice 3)', async () => {
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'what is a held result{Enter}');
  await userEvent.type(box(), 'zebra{Enter}');
  expect(asked().map((item) => item.textContent)).toEqual(['what is a held result', 'zebra']);
  await userEvent.click(page().getByRole('link', { name: HELP_WORDS.backToHome }));
  expect(page().getByText('/workspace')).toBeVisible();
  requestOpenHelp();
  expect(await page().findByRole('log', { name: HELP_WORDS.conversation })).toBeVisible();
  expect(asked().map((item) => item.textContent)).toEqual(['what is a held result', 'zebra']);

  await userEvent.click(page().getByRole('button', { name: HELP_WORDS.clear }));
  expect(page().queryByRole('log')).not.toBeInTheDocument();
  expect(page().getByRole('region', { name: HELP_WORDS.forThisPage })).toBeVisible();
});

it('lists screen- and role-aware questions for the page that ask directly when chosen (UI slice 3)', async () => {
  const view = show(PATIENT, ['clinician']);
  const question = within(page().getByRole('region', { name: HELP_WORDS.forThisPage })).getByRole('button', { name: 'What does a held result mean?' });
  expect(question).toBeVisible();
  await userEvent.click(question);
  expect(asked()).toHaveLength(1);
  expect(asked()[0]).toHaveTextContent('What does a held result mean?');
  expect(lastAnswer().getByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('held-results')}` })).toBeVisible();
  view.unmount();

  show('/usage', ['admin']);
  expect(page().getByRole('button', { name: 'What does the usage page count?' })).toBeVisible();
  expect(page().queryByRole('button', { name: 'What does a held result mean?' })).not.toBeInTheDocument();
});

it('answers "What can AI assistance answer?" with the article about itself', async () => {
  show(undefined, ['reader']);
  await userEvent.click(page().getByRole('button', { name: 'What can AI assistance answer?' }));
  expect(lastAnswer().getByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('what-help-answers')}` })).toBeVisible();
});

it(`keeps the last ${HELP_EXCHANGE_LIMIT} exchanges, and says so (C1-D2)`, async () => {
  show('/workspace', ['reader']);
  for (let n = 1; n <= HELP_EXCHANGE_LIMIT + 1; n += 1) await userEvent.type(box(), `zebra ${n}{Enter}`);
  expect(asked()).toHaveLength(HELP_EXCHANGE_LIMIT);
  expect(asked()[0]).toHaveTextContent('zebra 2');
  expect(asked().at(-1)).toHaveTextContent(`zebra ${HELP_EXCHANGE_LIMIT + 1}`);
  expect(page().getByText(HELP_WORDS.limit)).toBeVisible();
}, 20_000);

it('opens at an article it is asked for, once, with no message from the person (the command bar, "Learn why", the glossary)', async () => {
  show(PATIENT, ['clinician'], { articleId: 'held-results' });
  expect(await page().findByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('held-results')}` })).toBeVisible();
  expect(asked()).toHaveLength(0);
  expect(answers()).toHaveLength(1);
  expect(page().getByRole('link', { name: HELP_WORDS.backTo('the patient') })).toHaveAttribute('href', PATIENT);
});

it('has no WCAG A/AA violation, before anything is asked and with three exchanges', async () => {
  const { container } = show(PATIENT, ['clinician']);
  expect(await axe(container)).toHaveNoViolations();
  await userEvent.type(box(), 'what is a held result{Enter}');
  await userEvent.type(box(), 'zebra{Enter}');
  await userEvent.type(box(), 'can my patient take clopidogrel{Enter}');
  expect(await axe(container)).toHaveNoViolations();
});

it('expands source citation details from a citation pill while keeping the signer foot visible (UI slice 4)', async () => {
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'what is a held result{Enter}');
  const quoted = within(lastAnswer().getByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('held-results')}` }));
  expect(quoted.getByText('Reviewed and signed by Jan, Founder / Pharmacist, on 2026-12-14.')).toBeVisible();
  const pill = quoted.getByRole('button', { name: /Source details/ });
  expect(pill).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(pill);
  expect(pill).toHaveAttribute('aria-expanded', 'true');
  expect(quoted.getByText(/Article ID: held-results/)).toBeVisible();
});

it('falls back cleanly to English with lang="en" when the app language is Spanish and no Spanish article is published yet (UI slice 3)', async () => {
  setAppLanguage('es');
  try {
    show('/workspace', ['reader']);
    expect(page().getByText(HELP_WORDS.englishFallbackNote)).toBeVisible();
    await userEvent.type(box(), 'what is a held result{Enter}');
    const article = lastAnswer().getByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('held-results')}` });
    expect(article).toBeVisible();
    expect(article).toHaveAttribute('lang', 'en');
  } finally {
    setAppLanguage('en');
  }
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const released = {
  kind: 'model',
  label: MODEL_LABEL,
  sentences: ['A held result is not shown on the patient’s page until a reviewer has looked at it.'],
  cited: ['held-results'],
  links: [{ screen: 'worklist', label: 'Open the worklist' }],
};

it('asks nothing of the server while the curated engine says no model may answer (spec 053 C4c)', async () => {
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'what is a held result{Enter}');
  expect(apiFetch).not.toHaveBeenCalled();
  expect(lastAnswer().getByText(HELP_WORDS.source)).toBeVisible();
});

it('when the model may answer: "Writing an answer…", then exactly one answer, the released one, labelled and citing its articles (C4-D3)', async () => {
  // Forced for this one question only, so no later test inherits it.
  vi.mocked(modelMayAnswer).mockReturnValueOnce(true);
  let reply!: (response: Response) => void;
  apiFetch.mockReturnValue(new Promise((resolve) => (reply = resolve)));
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'what is a held result{Enter}');
  expect(lastAnswer().getByRole('status')).toHaveTextContent(HELP_WORDS.writing);
  expect(lastAnswer().queryByText(HELP_WORDS.source)).not.toBeInTheDocument();
  const [path, init] = apiFetch.mock.calls[0];
  expect(path).toBe('/api/v1/help/answer');
  expect(JSON.parse(String(init?.body))).toEqual({ question: 'what is a held result', pathname: '/workspace' });

  reply(json(released));
  expect(await lastAnswer().findByText(released.sentences[0])).toBeVisible();
  expect(lastAnswer().getByText(MODEL_LABEL)).toBeVisible();
  expect(lastAnswer().queryByText(HELP_WORDS.source)).not.toBeInTheDocument();
  expect(lastAnswer().queryByRole('status')).not.toBeInTheDocument();
  const cited = within(lastAnswer().getByRole('region', { name: HELP_WORDS.citedArticles }));
  expect(cited.getByText(titleOf('held-results'))).toBeVisible();
  expect(cited.getByText('Reviewed and signed by Jan, Founder / Pharmacist, on 2026-12-14.')).toBeVisible();
  expect(lastAnswer().getByRole('link', { name: 'Open the worklist' })).toHaveAttribute('href', '/workspace');
  expect(answers()).toHaveLength(1);
});

it('lists a cited glossary entry beside the cited articles, by its term and its signed line (spec 053 C4a5-D1)', async () => {
  vi.mocked(modelMayAnswer).mockReturnValueOnce(true);
  apiFetch.mockResolvedValueOnce(json({ ...released, cited: ['held-results', 'word-held'] }));
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'what is a held result{Enter}');
  expect(await lastAnswer().findByText(released.sentences[0])).toBeVisible();
  const cited = within(lastAnswer().getByRole('region', { name: HELP_WORDS.citedArticles }));
  expect(cited.getByText(titleOf('held-results'))).toBeVisible();
  expect(cited.getByText('On hold: needs review')).toBeVisible();
  expect(cited.getAllByText('Reviewed and signed by Jan, Founder / Pharmacist, on 2026-12-14.')).toHaveLength(2);
});

it('when the server does not answer with a model answer (503 while off, an error), shows the curated answer at once, with no error (C4c)', async () => {
  // Forced for these two questions only, so no later test inherits it.
  vi.mocked(modelMayAnswer).mockReturnValueOnce(true).mockReturnValueOnce(true);
  for (const reply of [json({ statusCode: 503, error: 'Service Unavailable' }, 503), json({ kind: 'curated', answer: { kind: 'closest', hits: [] } })]) {
    apiFetch.mockResolvedValueOnce(reply);
  }
  show('/workspace', ['reader']);
  await userEvent.type(box(), 'what is a held result{Enter}');
  expect(await lastAnswer().findByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('held-results')}` })).toBeVisible();
  expect(lastAnswer().getByText(HELP_WORDS.source)).toBeVisible();
  await userEvent.type(box(), 'what is a held result{Enter}');
  expect(await lastAnswer().findByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('held-results')}` })).toBeVisible();
  expect(apiFetch).toHaveBeenCalledTimes(2);
  expect(page().queryByRole('alert')).not.toBeInTheDocument();
});

it('a refusal never reaches the server (C4c)', async () => {
  show(PATIENT, ['clinician']);
  await userEvent.type(box(), 'can my patient take clopidogrel{Enter}');
  expect(lastAnswer().getByText(HELP_EN.refusal!.body)).toBeVisible();
  expect(apiFetch).not.toHaveBeenCalled();
});
