import { EvaluationsService } from './evaluations.service';
import { buildKnowledgeDiff } from './knowledge-diff';

describe('buildKnowledgeDiff (Spec 061 Slice 1)', () => {
  const EVAL_ID = '11111111-1111-4111-8111-111111111111';
  const PATIENT_ID = '22222222-2222-4222-8222-222222222222';
  const OLD_KS = 'a'.repeat(64);
  const NEW_KS = 'b'.repeat(64);

  it('classifies outcome-changed, wording-changed, added, removed, and unchanged drugs deterministically with changed items first', () => {
    const before = [
      { drug: 'clopidogrel', outcome: 'no-guideline' as const, strength: null, recommendationText: null, reasonCode: 'no-guideline-for-drug' },
      { drug: 'simvastatin', outcome: 'shown' as const, strength: 'Strong', recommendationText: '[Old CPIC wording]', reasonCode: null },
      { drug: 'warfarin', outcome: 'shown' as const, strength: 'Strong', recommendationText: '[Unchanged wording]', reasonCode: null },
      { drug: 'legacy-drug', outcome: 'held' as const, strength: null, recommendationText: null, reasonCode: 'gene-absent' },
    ];
    const after = [
      { drug: 'clopidogrel', outcome: 'shown' as const, strength: 'Strong', recommendationText: '[New CPIC wording]', reasonCode: null },
      { drug: 'simvastatin', outcome: 'shown' as const, strength: 'Moderate', recommendationText: '[Updated CPIC wording]', reasonCode: null },
      { drug: 'warfarin', outcome: 'shown' as const, strength: 'Strong', recommendationText: '[Unchanged wording]', reasonCode: null },
      { drug: 'citalopram', outcome: 'shown' as const, strength: 'Optional', recommendationText: '[Added CPIC wording]', reasonCode: null },
    ];

    const diff = buildKnowledgeDiff({
      evaluationId: EVAL_ID,
      patientId: PATIENT_ID,
      evaluatedWith: OLD_KS,
      loadedNow: NEW_KS,
      before,
      after,
    });

    expect(diff.status).toBe('changed');
    expect(diff.materiallyChanged).toBe(true);
    expect(diff.previewOnly).toBe(true);
    expect(diff.clinicalUse).toBe('not-approved');
    expect(diff.actionable).toBe(false);

    expect(diff.drugDiffs.map((d) => [d.drug, d.change])).toEqual([
      ['clopidogrel', 'outcome-changed'],
      ['simvastatin', 'wording-changed'],
      ['citalopram', 'added'],
      ['legacy-drug', 'removed'],
      ['warfarin', 'unchanged'],
    ]);
    expect(diff.drugDiffs[0]).toMatchObject({
      drug: 'clopidogrel',
      change: 'outcome-changed',
      before: { outcome: 'no-guideline', reasonCode: 'no-guideline-for-drug' },
      after: { outcome: 'shown', strength: 'Strong', recommendationText: '[New CPIC wording]' },
    });
  });

  it('reports status=same and materiallyChanged=false when knowledgeSetId and drug results are identical', () => {
    const items = [{ drug: 'simvastatin', outcome: 'shown' as const, strength: 'Strong', recommendationText: '[CPIC wording]', reasonCode: null }];
    const diff = buildKnowledgeDiff({
      evaluationId: EVAL_ID,
      patientId: PATIENT_ID,
      evaluatedWith: OLD_KS,
      loadedNow: OLD_KS,
      before: items,
      after: items,
    });

    expect(diff.status).toBe('same');
    expect(diff.materiallyChanged).toBe(false);
    expect(diff.drugDiffs).toHaveLength(1);
    expect(diff.drugDiffs[0]!.change).toBe('unchanged');
  });

  it('returns status=unavailable and materiallyChanged=false when no current knowledge set is loaded', () => {
    const diff = buildKnowledgeDiff({
      evaluationId: EVAL_ID,
      patientId: PATIENT_ID,
      evaluatedWith: OLD_KS,
      loadedNow: null,
      before: [],
      after: null,
    });

    expect(diff.status).toBe('unavailable');
    expect(diff.loadedNow).toBeNull();
    expect(diff.materiallyChanged).toBe(false);
    expect(diff.drugDiffs).toEqual([]);
  });
});

describe('EvaluationsService knowledge-diff & knowledgeStatus=changed (Spec 061 Slice 1)', () => {
  const TENANT = 'tenant-a';
  const PRINCIPAL = { sub: 'clin-1', tenantId: TENANT, roles: ['clinician'] as const };
  const EVAL_ID = '11111111-1111-4111-8111-111111111111';
  const PATIENT_ID = '22222222-2222-4222-8222-222222222222';
  const LAB_KS = 'a'.repeat(64);
  const SYN_KS = 'b'.repeat(64);

  it('forwards knowledgeChanged filter to ledger.evaluationPage when knowledgeStatus=changed', async () => {
    const evaluationPage = jest.fn().mockResolvedValue({
      items: [],
      total: 0,
      contexts: new Map(),
      currentIds: new Map(),
      links: new Map(),
      activeDisputes: 0,
    });
    const service = new EvaluationsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { evaluationPage } as never,
      undefined,
      { id: LAB_KS } as never,
      undefined,
      undefined,
      undefined,
      { id: SYN_KS } as never,
    );

    const res = await service.list(PRINCIPAL as never, { page: 1, pageSize: 5, current: 'true', knowledgeStatus: 'changed' });
    expect(res.data).toEqual([]);
    expect(evaluationPage).toHaveBeenCalledWith(
      TENANT,
      { current: true, knowledgeChanged: { labKnowledgeSetId: LAB_KS, syntheticKnowledgeSetId: SYN_KS } },
      { offset: 0, limit: 5 },
    );
  });

  it('returns 404 when evaluation is missing or belongs to another tenant, and unavailable when knowledge is unloaded (zero writes)', async () => {
    const insertEvaluation = jest.fn();
    const evaluationView = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        record: {
          id: EVAL_ID,
          patientId: PATIENT_ID,
          knowledgeSetId: LAB_KS,
          disposition: 'evaluated',
          binding: {},
          geneInputs: [],
          results: [{ drug: 'simvastatin', outcome: 'shown', strength: 'Strong', recommendationText: '[CPIC]', reasonCode: null }],
        },
        context: {},
        current: true,
        activeDisputes: 0,
        patientLink: 'verified',
      });

    const service = new EvaluationsService({} as never, {} as never, {} as never, {} as never, { evaluationView, insertEvaluation } as never, undefined);

    await expect(service.knowledgeDiff(PRINCIPAL as never, EVAL_ID)).rejects.toMatchObject({ status: 404 });

    const diff = await service.knowledgeDiff(PRINCIPAL as never, EVAL_ID);
    expect(diff).toMatchObject({
      evaluationId: EVAL_ID,
      patientId: PATIENT_ID,
      evaluatedWith: LAB_KS,
      loadedNow: null,
      status: 'unavailable',
      materiallyChanged: false,
      previewOnly: true,
      clinicalUse: 'not-approved',
      actionable: false,
    });
    expect(insertEvaluation).not.toHaveBeenCalled();
  });
});
