import { MAX_HOLD_MESSAGE_LENGTH, MAX_PATH_LENGTH, pgxCanonicalIngestionResultSchema, pgxIngestionProvenanceSchema, type PgxCanonicalIngestionResult } from './contracts';

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * The last step of both result readers: checks the result against the contract. A hold message that quotes a long value is shortened. A value
 * the contract cannot store (a note that is too long, too many notes) holds the report with that reason and stores no result, so a reader never
 * throws on what a laboratory sends. The order number and the patient are kept when they can be, so the hold is shown on its order.
 */
export function finishIngestion(result: PgxCanonicalIngestionResult): PgxCanonicalIngestionResult {
  const holdReasons = result.holdReasons.map((reason) => ({
    ...reason,
    message: shorten(reason.message, MAX_HOLD_MESSAGE_LENGTH),
    ...(reason.path ? { path: shorten(reason.path, MAX_PATH_LENGTH) } : {}),
  }));
  const checked = pgxCanonicalIngestionResultSchema.safeParse({ ...result, holdReasons });
  if (checked.success) return checked.data;

  const issue = checked.error.issues[0]!;
  const path = shorten(issue.path.join('.'), MAX_PATH_LENGTH);
  const problem = issue.code === 'too_big' ? `is over the limit of ${issue.maximum} ${issue.origin === 'array' ? 'entries' : 'characters'}` : 'is not in a form that can be stored';
  const { provenance, patientReference } = result;
  const fields = pgxIngestionProvenanceSchema.shape;
  const storable = (key: keyof typeof fields) => fields[key].safeParse(provenance[key]).success;
  return pgxCanonicalIngestionResultSchema.parse({
    ...result,
    status: 'held',
    holdReasons: [...holdReasons, { code: 'malformed-payload', message: `${path} ${problem}. No result was stored.`, path }],
    provenance: {
      ...provenance,
      sourceReportId: storable('sourceReportId') ? provenance.sourceReportId : null,
      placerOrderNumber: storable('placerOrderNumber') ? provenance.placerOrderNumber : null,
      fillerOrderNumber: storable('fillerOrderNumber') ? provenance.fillerOrderNumber : null,
      laboratoryId: storable('laboratoryId') ? provenance.laboratoryId : null,
      issuedAt: storable('issuedAt') ? provenance.issuedAt : null,
      reportStatus: storable('reportStatus') ? provenance.reportStatus : null,
      fhirProfile: storable('fhirProfile') ? provenance.fhirProfile : undefined,
      hl7MessageControlId: storable('hl7MessageControlId') ? provenance.hl7MessageControlId : undefined,
      hl7Version: storable('hl7Version') ? provenance.hl7Version : undefined,
    },
    patientReference: pgxCanonicalIngestionResultSchema.shape.patientReference.safeParse(patientReference).success ? patientReference : null,
    assay: { provided: false, method: null, referenceAssembly: null, nomenclatureVersion: null, limitations: [] },
    findings: [],
    auditAttachments: [],
  });
}
