export const USE_PURPOSES = ['clinical-care', 'tenant-quality-improvement', 'research', 'commercial-aggregate', 'payer-program'] as const;

export type UsePurpose = (typeof USE_PURPOSES)[number];

export const DATA_CLASSIFICATIONS = ['identifiable', 'coded', 'limited-data-set', 'de-identified'] as const;

export type DataClassification = (typeof DATA_CLASSIFICATIONS)[number];

const PURPOSE_SET = new Set<string>(USE_PURPOSES);
const CLASSIFICATION_SET = new Set<string>(DATA_CLASSIFICATIONS);
const SAFE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

export type TenantUseTermsErrorCode = 'invalid' | 'conflict' | 'forbidden' | 'ledger';

export class TenantUseTermsError extends Error {
  constructor(
    public readonly code: TenantUseTermsErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'TenantUseTermsError';
  }
}

export interface RecordTenantUseTermsInput {
  tenantId: string;
  agreementRef: string;
  agreementVersion: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  authorizedPurposes: readonly UsePurpose[];
  authorizedClassifications: readonly DataClassification[];
  deIdentificationAuthorized: boolean;
  by: string;
}

export interface TenantUseTermsRecord {
  id: string;
  ledgerEventId: string;
  tenantId: string;
  agreementRef: string;
  agreementVersion: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  authorizedPurposes: readonly UsePurpose[];
  authorizedClassifications: readonly DataClassification[];
  deIdentificationAuthorized: boolean;
  createdBy: string;
  createdAt: string;
}

export interface TenantUseTermsAdmin {
  record(input: RecordTenantUseTermsInput): Promise<TenantUseTermsRecord>;
  list(tenantId: string): Promise<TenantUseTermsRecord[]>;
}

export function validateTenantId(raw: string): string {
  const value = raw.trim();
  if (value.length < 1 || value.length > 128) {
    throw new TenantUseTermsError('invalid', '--tenant must be between 1 and 128 characters.');
  }
  return value;
}

export function validateOperatorId(raw: string): string {
  const value = raw.trim();
  if (value.length < 1 || value.length > 128) {
    throw new TenantUseTermsError('invalid', '--by must be between 1 and 128 characters.');
  }
  return value;
}

export function parseIsoTimestamp(raw: string, flagName: string): string {
  const trimmed = raw.trim();
  const parsed = Date.parse(trimmed);
  if (!trimmed || Number.isNaN(parsed)) {
    throw new TenantUseTermsError('invalid', `--${flagName} must be a valid ISO-8601 timestamp.`);
  }
  return new Date(parsed).toISOString();
}

export function validateRecordInput(input: RecordTenantUseTermsInput): RecordTenantUseTermsInput {
  const tenantId = validateTenantId(input.tenantId);
  const by = validateOperatorId(input.by);

  const agreementRef = input.agreementRef.trim();
  if (!SAFE_REF_RE.test(agreementRef) || agreementRef.length > 256) {
    throw new TenantUseTermsError('invalid', '--agreement-ref must match ^[A-Za-z0-9][A-Za-z0-9._:/-]*$ and be at most 256 characters.');
  }

  const agreementVersion = input.agreementVersion.trim();
  if (!SAFE_REF_RE.test(agreementVersion) || agreementVersion.length > 128) {
    throw new TenantUseTermsError('invalid', '--agreement-version must match ^[A-Za-z0-9][A-Za-z0-9._:/-]*$ and be at most 128 characters.');
  }

  const effectiveFrom = parseIsoTimestamp(input.effectiveFrom, 'effective-from');
  const effectiveUntil = input.effectiveUntil === null ? null : parseIsoTimestamp(input.effectiveUntil, 'effective-until');
  if (effectiveUntil !== null && Date.parse(effectiveUntil) <= Date.parse(effectiveFrom)) {
    throw new TenantUseTermsError('invalid', '--effective-until must be strictly later than --effective-from.');
  }

  const purposes = [...new Set(input.authorizedPurposes)];
  if (purposes.length < 1 || purposes.length > USE_PURPOSES.length) {
    throw new TenantUseTermsError('invalid', `--purposes must include between 1 and ${USE_PURPOSES.length} authorized purposes.`);
  }
  for (const purpose of purposes) {
    if (!PURPOSE_SET.has(purpose)) {
      throw new TenantUseTermsError('invalid', `Unknown purpose: ${purpose}. Allowed: ${USE_PURPOSES.join(', ')}.`);
    }
  }

  const classifications = [...new Set(input.authorizedClassifications)];
  if (classifications.length < 1 || classifications.length > DATA_CLASSIFICATIONS.length) {
    throw new TenantUseTermsError('invalid', `--classifications must include between 1 and ${DATA_CLASSIFICATIONS.length} data classifications.`);
  }
  for (const classification of classifications) {
    if (!CLASSIFICATION_SET.has(classification)) {
      throw new TenantUseTermsError('invalid', `Unknown classification: ${classification}. Allowed: ${DATA_CLASSIFICATIONS.join(', ')}.`);
    }
  }

  return {
    tenantId,
    agreementRef,
    agreementVersion,
    effectiveFrom,
    effectiveUntil,
    authorizedPurposes: purposes,
    authorizedClassifications: classifications,
    deIdentificationAuthorized: input.deIdentificationAuthorized,
    by,
  };
}
