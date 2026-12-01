import { describe, expect, it } from 'vitest';
import { buildFhirPgxOrderBundle, parseFhirPgxDiagnosticReport, sha256Hex, TELESPHOROS_NAMESPACE } from '../src/index';
import { makeSyntheticFhirResultBundle, SYNTHETIC_ORDER_REQUEST, SYNTHETIC_PDF_BYTES } from './fixtures/synthetic-fixtures';

describe('buildFhirPgxOrderBundle', () => {
  it('builds a deterministic FHIR R4 transaction bundle with ServiceRequest, Task, Specimen, Patient, Practitioner', () => {
    const bundleA = buildFhirPgxOrderBundle(SYNTHETIC_ORDER_REQUEST);
    const bundleB = buildFhirPgxOrderBundle(SYNTHETIC_ORDER_REQUEST);

    expect(bundleA).toEqual(bundleB);
    expect(bundleA.resourceType).toBe('Bundle');
    expect(bundleA.type).toBe('transaction');
    expect(bundleA.entry.map((e) => e.resource.resourceType)).toEqual(['Patient', 'Practitioner', 'Specimen', 'ServiceRequest', 'Task']);

    const sr = bundleA.entry[3].resource;
    expect(sr.status).toBe('active');
    expect(sr.intent).toBe('order');
    expect(sr.priority).toBe('urgent');
    expect(sr.orderDetail).toHaveLength(4);
    expect(JSON.stringify(sr.orderDetail)).toContain('HGNC:2621');
    expect(JSON.stringify(sr.orderDetail)).toContain('HGNC:2625');
    expect(JSON.stringify(sr.extension)).toContain('syn-consent-0001');
    expect(JSON.stringify(sr.extension)).toContain('expedited-48h');
    expect(bundleA.meta.tag[0].system).toBe(`${TELESPHOROS_NAMESPACE}/tags`);
  });

  it('rejects duplicate or unallowlisted target genes', () => {
    expect(() =>
      buildFhirPgxOrderBundle({
        ...SYNTHETIC_ORDER_REQUEST,
        targetGenes: ['CYP2C19', 'CYP2C19'],
      }),
    ).toThrow(/Duplicate target gene/);

    expect(() =>
      buildFhirPgxOrderBundle({
        ...SYNTHETIC_ORDER_REQUEST,
        targetGenes: ['UNKNOWN_GENE' as never],
      }),
    ).toThrow();
  });
});

describe('parseFhirPgxDiagnosticReport', () => {
  const fixedReceivedAt = '2026-12-01T14:35:00Z';

  it('parses a valid FHIR R4 Genomics Reporting 3.0.0 bundle into a ready canonical ingestion envelope', () => {
    const bundle = makeSyntheticFhirResultBundle();
    const res = parseFhirPgxDiagnosticReport(bundle, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('ready');
    expect(res.holdReasons).toEqual([]);
    expect(res.channel).toBe('fhir-r4-genomics-3.0.0');
    expect(res.clinicalUse).toBe('not-approved');
    expect(res.actionable).toBe(false);
    expect(res.patientReference).toBe('Patient/syn-pat-000001');
    expect(res.provenance.placerOrderNumber).toBe('syn-ord-2026-12-01-0001');
    expect(res.provenance.fillerOrderNumber).toBe('syn-fill-9901');
    expect(res.assay.method).toBe('Targeted NGS + TaqMan CYP2D6 CNV (Synthetic)');
    expect(res.assay.referenceAssembly).toBe('GRCh38');
    expect(res.assay.nomenclatureVersion).toBe('PharmVar v6.1');
    expect(res.findings).toHaveLength(3);

    const cyp2c19 = res.findings.find((f) => f.gene === 'CYP2C19');
    expect(cyp2c19?.hgncId).toBe('HGNC:2621');
    expect(cyp2c19?.reportedCall).toEqual({
      kind: 'diplotype',
      originalText: 'CYP2C19 *1/*2',
      value: '*1/*2',
      copyNumber: null,
    });
    expect(cyp2c19?.labPhenotype).toBe('Intermediate Metabolizer');

    const cyp2d6 = res.findings.find((f) => f.gene === 'CYP2D6');
    expect(cyp2d6?.copyNumber).toBe(3);
    expect(cyp2d6?.reportedCall).toEqual({
      kind: 'diplotype',
      originalText: '*1/*2x2',
      value: '*1/*2x2',
      copyNumber: 3,
    });

    expect(res.auditAttachments).toHaveLength(1);
    expect(res.auditAttachments[0]).toEqual({
      contentType: 'application/pdf',
      title: 'syn-pgx-report.pdf',
      sha256: sha256Hex(SYNTHETIC_PDF_BYTES),
      sizeBytes: SYNTHETIC_PDF_BYTES.byteLength,
      sourceRef: 'DocumentReference/syn-pdf-001',
    });
  });

  it('holds on preliminary DiagnosticReport status', () => {
    const bundle = makeSyntheticFhirResultBundle();
    (bundle.entry[0].resource as Record<string, unknown>).status = 'preliminary';
    const res = parseFhirPgxDiagnosticReport(bundle, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('unsupported-report-status');
  });

  it('holds on unallowlisted Observation LOINC code', () => {
    const bundle = makeSyntheticFhirResultBundle();
    (bundle.entry[3].resource as Record<string, unknown>).code = {
      coding: [{ system: 'http://loinc.org', code: '99999-9' }],
    };
    const res = parseFhirPgxDiagnosticReport(bundle, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('unrecognized-loinc-code');
  });

  it('holds on unrecognized gene identifier', () => {
    const bundle = makeSyntheticFhirResultBundle();
    const obs = bundle.entry[3].resource as { component: { valueCodeableConcept: { coding: { code: string; display: string }[] } }[] };
    obs.component[0].valueCodeableConcept.coding[0] = { code: 'HGNC:999999', display: 'NOTAPGXGENE' };
    const res = parseFhirPgxDiagnosticReport(bundle, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('unrecognized-gene');
  });

  it('holds on conflicting duplicate calls for the same gene', () => {
    const bundle = makeSyntheticFhirResultBundle();
    // Point SLCO1B1 observation at CYP2C19 with a conflicting diplotype
    const obs = bundle.entry[5].resource as {
      valueCodeableConcept: { text: string };
      component: { valueCodeableConcept: { coding: { system: string; code: string; display: string }[] } }[];
    };
    obs.valueCodeableConcept.text = '*1/*17';
    obs.component[0].valueCodeableConcept.coding[0] = { system: 'http://www.genenames.org', code: 'HGNC:2621', display: 'CYP2C19' };
    const res = parseFhirPgxDiagnosticReport(bundle, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('conflicting-target-calls');
  });

  it('holds on ambiguous or no-call diplotype without guessing', () => {
    const bundle = makeSyntheticFhirResultBundle();
    (bundle.entry[3].resource as { valueCodeableConcept: { text: string } }).valueCodeableConcept.text = '*1/*2 or *1/*3';
    const res = parseFhirPgxDiagnosticReport(bundle, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('ambiguous-or-unresolved-call');
    const cyp2c19 = res.findings.find((f) => f.gene === 'CYP2C19');
    expect(cyp2c19?.analyticalState).toBe('ambiguous');
    expect(cyp2c19?.reportedCall).toEqual({
      kind: 'unresolved',
      originalText: '*1/*2 or *1/*3',
      candidates: ['*1/*2', '*1/*3'],
    });
  });

  it('holds when assay limitation notes are completely absent', () => {
    const bundle = makeSyntheticFhirResultBundle();
    delete (bundle.entry[0].resource as Record<string, unknown>).note;
    delete (bundle.entry[3].resource as Record<string, unknown>).note;
    delete (bundle.entry[4].resource as Record<string, unknown>).note;
    const res = parseFhirPgxDiagnosticReport(bundle, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('missing-assay-limitations');
  });

  it('holds cleanly on malformed JSON and oversized payloads', () => {
    const malformed = parseFhirPgxDiagnosticReport('{not-json', { receivedAt: fixedReceivedAt });
    expect(malformed.status).toBe('held');
    expect(malformed.holdReasons[0].code).toBe('malformed-payload');

    const oversized = parseFhirPgxDiagnosticReport(JSON.stringify(makeSyntheticFhirResultBundle()), {
      receivedAt: fixedReceivedAt,
      maxBytes: 128,
    });
    expect(oversized.status).toBe('held');
    expect(oversized.holdReasons[0].code).toBe('payload-too-large');
  });
});
