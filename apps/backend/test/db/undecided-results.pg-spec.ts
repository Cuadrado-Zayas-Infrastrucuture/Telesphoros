import { randomUUID } from 'node:crypto';
import type { DrugResult } from '@telesphoros/cpic-schema';
import { cdrCurrentDecisionId } from '@telesphoros/shared-types';
import type { Database } from '../../src/db/database';
import { ClinicianDecisionBasisError, type ClinicianDecisionInput } from '../../src/storage/clinician-decisions';
import { PostgresLedgerRecordsRepository } from '../../src/storage/postgres/ledger-records.repository';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';
import { acceptanceFor, captureFor, citation, evaluationFor, heldResult, noGuidelineResult, seedLabReport, type SeededReport, sha, shownResult } from '../helpers/ledger-fixtures';
import { TestDatabase } from '../helpers/tenant-pass';

// The results that still need a decision, at the repository, where the SQL is. Expected lists are written by hand. Synthetic data only.
const usingPostgres = process.env.TEST_STORAGE === 'postgres';
(usingPostgres ? describe : describe.skip)('undecided results', () => {
  let db: EphemeralDatabase;
  let database: Database;
  let repo: PostgresLedgerRecordsRepository;
  let superuser: Database;
  let bypassing: PostgresLedgerRecordsRepository;
  beforeAll(async () => {
    db = await createEphemeralDatabase();
    database = new TestDatabase({ url: db.appUrl, ssl: 'disable' });
    repo = new PostgresLedgerRecordsRepository(database);
    // A superuser bypasses row-level security, so with it the query's OWN tenant conditions are the only thing left standing.
    superuser = new TestDatabase({ url: db.adminUrl, ssl: 'disable' });
    bypassing = new PostgresLedgerRecordsRepository(superuser);
  }, 60_000);
  afterAll(async () => {
    await superuser.onModuleDestroy();
    await database.onModuleDestroy();
    await db.drop();
  });

  const KNOWLEDGE = sha('knowledge'); // the set evaluationFor() names
  const LOADED = { labKnowledgeSetId: KNOWLEDGE, syntheticKnowledgeSetId: null };
  const ALL = { offset: 0, limit: 20 };

  /** A shown result for `drug` that cites the cell named after it. */
  const shown = (drug: string, strength = 'Strong') =>
    ({ ...shownResult, drug, strength, citation: { ...citation, locator: { table: 'recommendations', row: drug, column: null } } }) as DrugResult;
  const abstained = { ...heldResult, outcome: 'abstained', drug: 'drug-abstained', reasonCode: 'association-abstained' } as unknown as DrugResult;
  delete (abstained as { citation?: unknown }).citation;
  const noRecommendation = {
    ...shown('drug-no-recommendation', 'No recommendation'),
    outcome: 'no-published-recommendation',
    reasonCode: 'no-published-recommendation',
  } as unknown as DrugResult;

  async function organization() {
    const tenant = `t-${randomUUID().slice(0, 8)}`;
    const clinician = `syn-clin-${tenant}`;
    let made = 0;

    /** One more evaluation of a stored report. Each has its own packet, so each is new; the knowledge set stays the same unless given. */
    const evaluate = async (r: Stored, results: DrugResult[], over: Record<string, unknown> = {}) => {
      const base = evaluationFor(r.report, r.captureId, r.acceptanceId, { results, ...over });
      const { record } = await repo.insertEvaluation(tenant, 'syn-system', {
        ...base,
        binding: { ...base.binding, packetHash: sha(`packet-${++made}`), ...(over.binding as object) },
      });
      return stored(record.id as string, r.report.patientId);
    };
    const decideLink = (report: SeededReport, decision: 'verified' | 'rejected') =>
      repo.insertPatientDecision(tenant, 'syn-verifier', {
        reportId: report.reportId,
        expectedReport: { patientId: report.patientId, sha256: report.pdfSha256, objectVersion: report.objectVersion },
        decision,
        method: 'person-confirmed',
        basisCode: decision === 'verified' ? 'no-identifier-on-report' : 'different-person',
      });
    const register = async (label: string, link: 'verified' | 'rejected' | 'none' = 'verified'): Promise<Stored> => {
      const report = await seedLabReport(db.adminUrl, tenant, { label });
      const capture = captureFor(report);
      const c = await repo.insertCapture(tenant, report.uploader, capture);
      const a = await repo.insertAcceptance(tenant, 'syn-reviewer', acceptanceFor(c.record.id, capture));
      if (link !== 'none') await decideLink(report, link);
      return { report, captureId: c.record.id, acceptanceId: a.record.id };
    };
    /** A patient with one verified report and one evaluation of it. */
    const patient = async (label: string, results: DrugResult[]) => {
      const r = await register(label);
      return { ...r, patientId: r.report.patientId, ...(await evaluate(r, results)) };
    };
    const dispute = async (drug: string) =>
      (
        await repo.raiseDispute(tenant, 'syn-disputer', {
          guidelineId: 'syn-guideline',
          guidelineVersion: '1',
          guidelineContentSha256: sha('guideline'),
          locator: { table: 'recommendations', row: drug },
          note: 'SYN dispute',
        })
      ).record.id as string;
    const settle = (disputeId: string, decision: 'upheld' | 'dismissed') => repo.decideDispute(tenant, 'syn-decider', { disputeId, decision, evidenceNote: 'SYN evidence' });
    const decide = async (e: Evaluated, drug: string, extra: Partial<ClinicianDecisionInput> = {}) =>
      (
        await repo.insertClinicianDecision(tenant, clinician, {
          resultId: e.ids[drug]!,
          evaluationId: e.evaluationId,
          patientId: e.evaluatedPatientId,
          entryKind: 'decision',
          previousEntryId: null,
          response: 'accepted',
          detailCodes: [],
          reviewBy: null,
          request: { id: randomUUID(), hash: 'a'.repeat(64) },
          ...extra,
        })
      ).record.id as string;
    const withdraw = (e: Evaluated, drug: string, previousEntryId: string) => decide(e, drug, { entryKind: 'entered-in-error', previousEntryId, response: null });
    const correct = async (evaluationId: string, kind: 'retraction' | 'reinstatement', previousCorrectionId?: string) =>
      (
        await repo.insertCorrection(tenant, kind === 'retraction' ? 'syn-reviewer' : 'syn-reviewer-2', {
          evaluationId,
          kind,
          reasonCode: kind === 'retraction' ? 'software-defect' : 'retraction-mistaken',
          previousCorrectionId,
        })
      ).record.id as string;
    const page = (over = ALL, loaded: Parameters<typeof repo.undecidedResults>[1] = LOADED) => repo.undecidedResults(tenant, loaded, over);
    /** The list as a reader sees it: each patient's label and the medicines named. */
    const listed = async () => (await page()).items.map((p) => [p.label, p.results.map((r) => r.drug)]);

    await withAdmin(db.adminUrl, async (c) => {
      await c.query(`INSERT INTO tenants (id, display_name, created_by, changed_by) VALUES ($1, $1, 'test-helper', 'test-helper') ON CONFLICT (id) DO NOTHING`, [tenant]);
      await c.query(`INSERT INTO tenant_memberships (tenant_id, sub, status, roles, changed_by) VALUES ($1, $2, 'active', ARRAY['clinician'], 'syn-test')`, [tenant, clinician]);
    });
    return { tenant, clinician, register, evaluate, patient, decideLink, dispute, settle, decide, withdraw, correct, page, listed };
  }
  interface Stored {
    report: SeededReport;
    captureId: string;
    acceptanceId: string;
  }
  interface Evaluated {
    evaluationId: string;
    evaluatedPatientId: string;
    /** Result ids by medicine. */
    ids: Record<string, string>;
  }
  async function stored(evaluationId: string, evaluatedPatientId: string): Promise<Evaluated> {
    const rows = await withAdmin(
      db.adminUrl,
      async (c) => (await c.query<{ id: string; drug: string }>('SELECT id::text AS id, drug FROM evaluation_results WHERE evaluation_id = $1', [evaluationId])).rows,
    );
    return { evaluationId, evaluatedPatientId, ids: Object.fromEntries(rows.map((r) => [r.drug, r.id])) };
  }
  /** Facts the application cannot produce (a deleted patient with results, a replaced file), written as the superuser with triggers off. */
  const force = (sql: string, values: unknown[]) =>
    withAdmin(db.adminUrl, async (c) => {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica');
      const { rowCount } = await c.query(sql, values);
      await c.query('COMMIT');
      expect(rowCount).toBe(1); // control: the fact was written
    });

  describe('which results wait', () => {
    it('lists a shown result, with its ids; held, abstained, no-recommendation and no-guideline results beside it are absent', async () => {
      const o = await organization();
      const p = await o.patient('SYN-1', [heldResult, abstained, noRecommendation, noGuidelineResult, shown('drug-a')]);
      expect(Object.keys(p.ids)).toHaveLength(5); // control: all five are stored
      expect(await o.page()).toEqual({
        items: [
          {
            patientId: p.patientId,
            label: 'SYN-1',
            resultCount: 1,
            results: [{ resultId: p.ids['drug-a'], evaluationId: p.evaluationId, drug: 'drug-a', knowledgeStatus: 'same' }],
          },
        ],
        total: 1,
        resultTotal: 1,
        disputedTotal: 0,
      });
    });

    it('counts only the newest evaluation of a report, and none when that one is retracted, until it is reinstated', async () => {
      const o = await organization();
      const r = await o.register('SYN-1');
      await o.evaluate(r, [shown('drug-old')]);
      expect(await o.listed()).toEqual([['SYN-1', ['drug-old']]]);
      const newer = await o.evaluate(r, [shown('drug-new')]);
      expect(await o.listed()).toEqual([['SYN-1', ['drug-new']]]);
      const retraction = await o.correct(newer.evaluationId, 'retraction');
      expect(await o.listed()).toEqual([]); // the older one is not promoted
      await o.correct(newer.evaluationId, 'reinstatement', retraction);
      expect(await o.listed()).toEqual([['SYN-1', ['drug-new']]]);
    });

    it('leaves out a superseded evaluation: nothing older on the report is listed in its place', async () => {
      const o = await organization();
      const r = await o.register('SYN-1');
      const older = await o.evaluate(r, [shown('drug-old')]);
      const newer = await o.evaluate(r, [shown('drug-new')]);
      expect(await o.listed()).toEqual([['SYN-1', ['drug-new']]]);
      await repo.insertCorrection(o.tenant, 'syn-reviewer', {
        evaluationId: newer.evaluationId,
        kind: 'supersession',
        reasonCode: 'software-defect',
        replacementEvaluationId: older.evaluationId,
      });
      expect(await o.listed()).toEqual([]);
    });

    it('leaves out a held evaluation, even one whose rows include a shown result', async () => {
      const o = await organization();
      const r = await o.register('SYN-1');
      const held = await o.evaluate(r, [shown('drug-a')], { disposition: 'held', holdCode: 'source-limit', captureAcceptanceId: null, geneInputs: [], occurrences: [] });
      expect(held.ids['drug-a']).toBeDefined(); // control: the database stores it
      expect(await o.listed()).toEqual([]);
      await o.evaluate(r, [shown('drug-a')]);
      expect(await o.listed()).toEqual([['SYN-1', ['drug-a']]]);
    });

    it('needs the report verified as the patient’s for the file it holds now', async () => {
      const o = await organization();
      for (const link of ['none', 'rejected', 'verified'] as const) await o.evaluate(await o.register(`SYN-${link}`, link), [shown('drug-a')]);
      const replaced = await o.patient('SYN-replaced', [shown('drug-a')]);
      expect(await o.listed()).toEqual([
        ['SYN-verified', ['drug-a']],
        ['SYN-replaced', ['drug-a']],
      ]);
      await force('UPDATE reports SET sha256 = $2 WHERE id = $1', [replaced.report.reportId, sha('another file')]);
      expect(await o.listed()).toEqual([['SYN-verified', ['drug-a']]]);
    });

    it('says whether the guidelines are still the loaded ones: same, changed, unknown, and same again for a set a dispute overlay was built on', async () => {
      const o = await organization();
      const r = await o.register('SYN-1');
      await o.evaluate(r, [shown('drug-a')]);
      const status = async (lab: string | null, synthetic: string | null = null) =>
        (await o.page(ALL, { labKnowledgeSetId: lab, syntheticKnowledgeSetId: synthetic })).items[0]?.results[0]?.knowledgeStatus;
      expect([await status(KNOWLEDGE), await status(sha('newer')), await status(null), await status(null, KNOWLEDGE)]).toEqual(['same', 'changed', 'unknown', 'unknown']);
      await o.evaluate(r, [shown('drug-a')], { knowledgeSetId: sha('overlaid'), binding: { overlay: { baseKnowledgeSetId: KNOWLEDGE } } });
      expect(await status(KNOWLEDGE)).toBe('same');
    });
  });

  describe('disputes', () => {
    it('a dispute takes out only the results that cite its cell, and counts them; dismissing it brings them back, upholding it does not', async () => {
      const o = await organization();
      await o.patient('SYN-1', [shown('drug-a'), shown('drug-b')]);
      await o.patient('SYN-2', [shown('drug-b')]);
      const first = await o.dispute('drug-b');
      expect(await o.page()).toMatchObject({ items: [{ label: 'SYN-1', resultCount: 1, results: [{ drug: 'drug-a' }] }], total: 1, resultTotal: 1, disputedTotal: 2 });
      await o.settle(first, 'dismissed');
      expect(await o.page()).toMatchObject({
        items: [
          { label: 'SYN-1', resultCount: 2 },
          { label: 'SYN-2', resultCount: 1 },
        ],
        total: 2,
        resultTotal: 3,
        disputedTotal: 0,
      });
      await o.settle(await o.dispute('drug-a'), 'upheld');
      expect(await o.page()).toMatchObject({ items: [{ results: [{ drug: 'drug-b' }] }, { results: [{ drug: 'drug-b' }] }], resultTotal: 2, disputedTotal: 1 });
    });

    it('a disputed result that already has a decision is not counted as waiting on the dispute', async () => {
      const o = await organization();
      const p = await o.patient('SYN-1', [shown('drug-a')]);
      await o.decide(p, 'drug-a');
      await o.dispute('drug-a');
      expect(await o.page()).toEqual({ items: [], total: 0, resultTotal: 0, disputedTotal: 0 });
    });
  });

  describe('decisions', () => {
    // Each history, step by step, and whether the result waits after it. Written by hand; cdrCurrentDecisionId must say the same of the same entries.
    const HISTORIES: [string, Array<'decide' | 'defer' | 'clarify' | 'amend' | 'withdraw'>, boolean][] = [
      ['no entry', [], true],
      ['decided', ['decide'], false],
      ['deferred', ['defer'], false],
      ['clarification requested', ['clarify'], false],
      ['decided, then amended', ['decide', 'amend'], false],
      ['decided, then withdrawn', ['decide', 'withdraw'], true],
      ['decided, amended, and the amendment withdrawn', ['decide', 'amend', 'withdraw'], false],
      ['decided twice, the second withdrawn', ['decide', 'decide', 'withdraw'], false],
      ['withdrawn, then decided again', ['decide', 'withdraw', 'decide'], false],
      ['withdrawn twice', ['decide', 'withdraw', 'decide', 'withdraw'], true],
    ];
    it.each(HISTORIES)('%s', async (_name, steps, waits) => {
      const o = await organization();
      const p = await o.patient('SYN-1', [shown('drug-a')]);
      let head: string | null = null;
      for (const step of steps) {
        const next: Partial<ClinicianDecisionInput> = {
          decide: {},
          defer: { response: 'deferred' as const, detailCodes: ['access'] },
          clarify: { response: 'clarification-requested' as const, detailCodes: ['information-needed'] },
          amend: { entryKind: 'amendment' as const },
          withdraw: { entryKind: 'entered-in-error' as const, response: null },
        }[step];
        head = await o.decide(p, 'drug-a', { ...next, previousEntryId: head });
      }
      expect(await o.listed()).toEqual(waits ? [['SYN-1', ['drug-a']]] : []);
      const entries = (await repo.clinicianDecisionHistory(o.tenant, p.ids['drug-a']!))!.entries;
      expect(entries).toHaveLength(steps.length); // control
      expect(cdrCurrentDecisionId(entries as unknown as Parameters<typeof cdrCurrentDecisionId>[0]) === null).toBe(waits);
    });

    it('a decision on one medicine leaves the others waiting; a new evaluation makes the decided one wait again', async () => {
      const o = await organization();
      const r = await o.register('SYN-1');
      const e = await o.evaluate(r, [shown('drug-a'), shown('drug-b')]);
      await o.decide(e, 'drug-a');
      expect(await o.listed()).toEqual([['SYN-1', ['drug-b']]]);
      await o.evaluate(r, [shown('drug-a'), shown('drug-b')]);
      expect(await o.listed()).toEqual([['SYN-1', ['drug-a', 'drug-b']]]);
    });

    it('every listed result accepts a decision; every disputed, held, retracted or older one refuses it', async () => {
      const o = await organization();
      const r = await o.register('SYN-1');
      const older = await o.evaluate(r, [shown('drug-a')]);
      const current = await o.evaluate(r, [shown('drug-a'), shown('drug-b'), shown('drug-disputed'), heldResult]);
      const retracted = await o.patient('SYN-2', [shown('drug-a')]);
      await o.correct(retracted.evaluationId, 'retraction');
      const alias = await o.patient('SYN-alias', [shown('drug-c')]);
      const root = await o.patient('SYN-root', [shown('drug-d')]);
      await merge(o.tenant, alias.patientId, root.patientId);
      await o.dispute('drug-disputed');

      const known: Evaluated[] = [older, current, retracted, alias, root];
      const named = (await o.page()).items.flatMap((p) => p.results);
      expect(named.map((x) => x.drug)).toEqual(['drug-a', 'drug-b', 'drug-c', 'drug-d']);
      for (const { resultId, evaluationId, drug } of named) {
        const e = known.find((x) => x.evaluationId === evaluationId)!;
        expect(e.ids[drug]).toBe(resultId);
        await o.decide(e, drug);
      }
      expect((await o.page()).total).toBe(0);
      for (const [e, drug] of [
        [older, 'drug-a'],
        [current, 'drug-disputed'],
        [current, heldResult.drug],
        [retracted, 'drug-a'],
      ] as const) {
        await expect(o.decide(e, drug)).rejects.toBeInstanceOf(ClinicianDecisionBasisError);
      }
    });
  });

  const merge = async (tenant: string, sourcePatientId: string, targetPatientId: string) => {
    const proposal = await repo.insertMergeProposal(tenant, 'syn-proposer', { kind: 'merge', sourcePatientId, targetPatientId, reasonCode: 'entered-twice' });
    await repo.insertMergeDecision(tenant, 'syn-merge-decider', { proposalId: proposal.record.id, decision: 'approved' });
  };

  describe('patients', () => {
    it('lists a merged patient once, under the surviving record, with the results of both', async () => {
      const o = await organization();
      const alias = await o.patient('SYN-alias', [shown('drug-a')]);
      const root = await o.patient('SYN-root', [shown('drug-b')]);
      expect(await o.listed()).toEqual([
        ['SYN-alias', ['drug-a']],
        ['SYN-root', ['drug-b']],
      ]);
      await merge(o.tenant, alias.patientId, root.patientId);
      const page = await o.page();
      expect(page).toMatchObject({ items: [{ patientId: root.patientId, label: 'SYN-root', resultCount: 2, results: [{ drug: 'drug-a' }, { drug: 'drug-b' }] }], total: 1 });
      expect(page.items).toHaveLength(1);
    });

    it('leaves out a deleted patient, from the list and from every count', async () => {
      const o = await organization();
      const gone = await o.patient('SYN-gone', [shown('drug-a')]);
      await o.patient('SYN-2', [shown('drug-b')]);
      expect((await o.page()).total).toBe(2);
      await force('UPDATE patients SET deleted_at = now() WHERE id = $1', [gone.patientId]);
      expect(await o.page()).toMatchObject({ items: [{ label: 'SYN-2' }], total: 1, resultTotal: 1 });
    });

    it('never lists or counts another organization’s results, nor lets its disputes hide ours, when only the query protects them', async () => {
      const ours = await organization();
      const theirs = await organization();
      await ours.patient('SYN-ours', [shown('drug-a')]);
      await theirs.patient('SYN-theirs', [shown('drug-a'), shown('drug-b')]);
      await theirs.dispute('drug-a');
      const seen = await withAdmin(
        db.adminUrl,
        async (c) => (await c.query<{ n: number }>('SELECT count(*)::int AS n FROM evaluations WHERE tenant_id = ANY($1)', [[ours.tenant, theirs.tenant]])).rows[0]!.n,
      );
      expect(seen).toBe(2); // control: both are in this database
      for (const reader of [repo, bypassing]) {
        const mine = await reader.undecidedResults(ours.tenant, LOADED, ALL);
        expect(mine).toMatchObject({ items: [{ label: 'SYN-ours', resultCount: 1 }], total: 1, resultTotal: 1, disputedTotal: 0 });
        expect(mine.items).toHaveLength(1);
        expect(await reader.undecidedResults(theirs.tenant, LOADED, ALL)).toMatchObject({
          items: [{ label: 'SYN-theirs', resultCount: 1 }],
          total: 1,
          resultTotal: 1,
          disputedTotal: 1,
        });
      }
    });
  });

  describe('order and counts', () => {
    it('puts the longest-waiting patient first and medicines in stored order: a newer, stronger recommendation does not jump ahead', async () => {
      const o = await organization();
      const early = await o.register('SYN-z-early');
      await o.patient('SYN-m-middle', [shown('drug-m', 'Moderate')]);
      await o.patient('SYN-a-late', [shown('drug-a', 'Strong')]);
      expect(await o.listed()).toEqual([
        ['SYN-m-middle', ['drug-m']],
        ['SYN-a-late', ['drug-a']],
      ]);
      await o.evaluate(early, [shown('drug-z', 'Optional'), shown('drug-y', 'Moderate'), shown('drug-x', 'Strong'), shown('drug-w', 'Strong')]);
      const { items } = await o.page();
      // Registered first but evaluated last, so it waits behind the other two.
      expect(items.map((p) => [p.label, p.resultCount, p.results.map((r) => r.drug)])).toEqual([
        ['SYN-m-middle', 1, ['drug-m']],
        ['SYN-a-late', 1, ['drug-a']],
        ['SYN-z-early', 4, ['drug-z', 'drug-y', 'drug-x']], // three are named, four are counted
      ]);
    });

    it('gives the same totals on every page, and on a page past the end', async () => {
      const o = await organization();
      for (const n of [1, 2, 3]) await o.patient(`SYN-${n}`, [shown('drug-a'), shown('drug-b'), shown('drug-c')]);
      await o.dispute('drug-c');
      const totals = { total: 3, resultTotal: 6, disputedTotal: 3 };
      const labels = async (offset: number) => {
        const page = await o.page({ offset, limit: 2 });
        expect(page).toMatchObject(totals);
        return page.items.map((p) => p.label);
      };
      expect([await labels(0), await labels(2), await labels(40)]).toEqual([['SYN-1', 'SYN-2'], ['SYN-3'], []]);
    });

    it('answers an organization with nothing waiting with an empty page and zeros', async () => {
      expect(await (await organization()).page()).toEqual({ items: [], total: 0, resultTotal: 0, disputedTotal: 0 });
    });
  });
});
