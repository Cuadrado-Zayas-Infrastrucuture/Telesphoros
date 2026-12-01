import { describe, expect, it } from 'vitest';
import { buildHl7OmlO21, escapeHl7Value, parseHl7OruR01, sha256Hex, unescapeHl7Value } from '../src/index';
import { makeSyntheticHl7OruR01, SYNTHETIC_ORDER_REQUEST, SYNTHETIC_PDF_BYTES } from './fixtures/synthetic-fixtures';

describe('buildHl7OmlO21', () => {
  it('builds a deterministic HL7 v2.5.1 OML^O21 order with MSH, PID, ORC, OBR, NTE, SPM', () => {
    const msgA = buildHl7OmlO21(SYNTHETIC_ORDER_REQUEST);
    const msgB = buildHl7OmlO21(SYNTHETIC_ORDER_REQUEST);

    expect(msgA).toBe(msgB);
    const segments = msgA.split('\r').filter((s) => s.length > 0);
    expect(segments.map((s) => s.slice(0, 3))).toEqual(['MSH', 'PID', 'ORC', 'OBR', 'NTE', 'SPM']);
    expect(segments[0]).toContain('|OML^O21^OML_O21|syn-ord-2026-12-01-0001|T|2.5.1');
    expect(segments[3]).toContain('|51969-4^Synthetic Core Pharmacogenomics Panel^LN^TEL-PGX-CORE-18^');
    expect(segments[4]).toContain('CYP2C19[HGNC:2621]');
    expect(segments[4]).toContain('TAT:expedited-48h');
    expect(segments[4]).toContain('CONSENT:syn-consent-0001');
    expect(segments[5]).toContain('258564008^Buccal smear sample^SCT');
  });

  it('escapes and unescapes HL7 v2 special characters losslessly', () => {
    const raw = 'Clinic | A^B & C~D \\ E';
    const escaped = escapeHl7Value(raw);
    expect(escaped).toBe('Clinic \\F\\ A\\S\\B \\T\\ C\\R\\D \\E\\ E');
    expect(unescapeHl7Value(escaped)).toBe(raw);
  });
});

describe('parseHl7OruR01', () => {
  const fixedReceivedAt = '2026-12-01T14:35:00Z';

  it('parses a valid HL7 v2.5.1 ORU^R01 with discrete OBX segments and PDF ED audit attachment', () => {
    const raw = makeSyntheticHl7OruR01();
    const res = parseHl7OruR01(raw, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('ready');
    expect(res.holdReasons).toEqual([]);
    expect(res.channel).toBe('hl7-v2-oru-r01');
    expect(res.patientReference).toBe('syn-pat-000001');
    expect(res.provenance.placerOrderNumber).toBe('syn-ord-2026-12-01-0001');
    expect(res.provenance.fillerOrderNumber).toBe('syn-fill-9901');
    expect(res.provenance.hl7MessageControlId).toBe('MSG-SYN-0001');
    expect(res.provenance.hl7Version).toBe('2.5.1');
    expect(res.assay.method).toBe('Targeted NGS + TaqMan CNV (Synthetic)');
    expect(res.assay.referenceAssembly).toBe('GRCh38');
    expect(res.assay.nomenclatureVersion).toBe('PharmVar v6.1');
    expect(res.findings).toHaveLength(2);

    const cyp2c19 = res.findings.find((f) => f.gene === 'CYP2C19');
    expect(cyp2c19?.reportedCall).toEqual({
      kind: 'diplotype',
      originalText: '*1/*2',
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
      title: 'Synthetic PDF Report',
      sha256: sha256Hex(SYNTHETIC_PDF_BYTES),
      sizeBytes: SYNTHETIC_PDF_BYTES.byteLength,
      sourceRef: 'OBX[9]',
    });
  });

  it('holds on unsupported HL7 message type', () => {
    const raw = makeSyntheticHl7OruR01().replace('ORU^R01^ORU_R01', 'ADT^A01^ADT_A01');
    const res = parseHl7OruR01(raw, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('unsupported-hl7-message-type');
  });

  it('holds on preliminary OBR-25 status', () => {
    const raw = makeSyntheticHl7OruR01().replace('|||F\r', '|||P\r');
    const res = parseHl7OruR01(raw, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('unsupported-report-status');
  });

  it('holds on unallowlisted OBX LOINC code', () => {
    const raw = makeSyntheticHl7OruR01().replace('81263-6^Star Allele Diplotype^LN|1|*1/*2', '99999-9^Custom Local Code^L|1|*1/*2');
    const res = parseHl7OruR01(raw, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('unallowlisted-obx-code');
  });

  it('holds on conflicting diplotypes for the same gene', () => {
    const raw = `${makeSyntheticHl7OruR01()}OBX|10|CWE|48018-6^Gene Studied^LN|3|HGNC:2621^CYP2C19^HGNC||||||F\rOBX|11|ST|81263-6^Star Allele Diplotype^LN|3|*1/*17||||||F\r`;
    const res = parseHl7OruR01(raw, { receivedAt: fixedReceivedAt });

    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('conflicting-target-calls');
  });

  it('holds on missing PID/OBR segments or missing NTE assay limitations', () => {
    const noPid = makeSyntheticHl7OruR01()
      .split('\r')
      .filter((s) => !s.startsWith('PID|'))
      .join('\r');
    const resNoPid = parseHl7OruR01(noPid, { receivedAt: fixedReceivedAt });
    expect(resNoPid.status).toBe('held');
    expect(resNoPid.holdReasons.map((h) => h.code)).toContain('missing-required-segment');

    const noNte = makeSyntheticHl7OruR01()
      .split('\r')
      .filter((s) => !s.startsWith('NTE|'))
      .join('\r');
    const resNoNte = parseHl7OruR01(noNte, { receivedAt: fixedReceivedAt });
    expect(resNoNte.status).toBe('held');
    expect(resNoNte.holdReasons.map((h) => h.code)).toContain('missing-assay-limitations');
  });

  it('holds on empty or oversized HL7 payloads', () => {
    expect(parseHl7OruR01('', { receivedAt: fixedReceivedAt }).holdReasons[0].code).toBe('malformed-payload');
    expect(parseHl7OruR01(makeSyntheticHl7OruR01(), { receivedAt: fixedReceivedAt, maxBytes: 64 }).holdReasons[0].code).toBe('payload-too-large');
  });
});
