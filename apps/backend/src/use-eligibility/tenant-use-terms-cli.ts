import {
  DATA_CLASSIFICATIONS,
  TenantUseTermsError,
  USE_PURPOSES,
  validateRecordInput,
  validateTenantId,
  type DataClassification,
  type TenantUseTermsAdmin,
  type UsePurpose,
} from './tenant-use-terms';

export const TENANT_USE_TERMS_USAGE = `  tenant-use-terms record --tenant ID --agreement-ref REF --agreement-version VER --effective-from ISO
                          [--effective-until ISO] --purposes CSV --classifications CSV --de-identification true|false --by OPERATOR
  tenant-use-terms list --tenant ID
                                operator-only append-only record of tenant use terms (DATABASE_URL and DATABASE_MIGRATOR_URL;
                                the organization must be registered and active; Spec 020 E2, synthetic only).
                                Never exposed to tenant administrators. Purposes: ${USE_PURPOSES.join(', ')}.
                                Classifications: ${DATA_CLASSIFICATIONS.join(', ')}.
`;

const RECORD_FLAGS = new Set(['tenant', 'agreement-ref', 'agreement-version', 'effective-from', 'effective-until', 'purposes', 'classifications', 'de-identification', 'by']);

const LIST_FLAGS = new Set(['tenant']);

function parseFlags(args: string[], allowed: ReadonlySet<string>): Map<string, string> {
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (!flag?.startsWith('--') || value === undefined || value.startsWith('--')) {
      throw new TenantUseTermsError('invalid', `Expected "--name value" pairs, got: ${args.slice(i).join(' ')}`);
    }
    const key = flag.slice(2);
    if (!allowed.has(key)) {
      throw new TenantUseTermsError('invalid', `Unknown flag: --${key}`);
    }
    if (values.has(key)) {
      throw new TenantUseTermsError('invalid', `Duplicate flag: --${key}`);
    }
    values.set(key, value);
  }
  return values;
}

function parseCsv(raw: string, flagName: string): string[] {
  const items = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (items.length === 0) {
    throw new TenantUseTermsError('invalid', `--${flagName} must contain at least one value.`);
  }
  return items;
}

function parseStrictBoolean(raw: string, flagName: string): boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new TenantUseTermsError('invalid', `--${flagName} must be "true" or "false".`);
}

/** `tenant-use-terms ...`: operator command for Spec 020 E2. Returns the exit code. */
export async function runTenantUseTerms(admin: TenantUseTermsAdmin, args: string[], out: (line: string) => void): Promise<number> {
  const [action, ...rest] = args;
  try {
    if (action === 'record') {
      const flags = parseFlags(rest, RECORD_FLAGS);
      const need = (name: string): string => {
        const value = flags.get(name);
        if (value === undefined) throw new TenantUseTermsError('invalid', `--${name} is required.`);
        return value;
      };
      const input = validateRecordInput({
        tenantId: need('tenant'),
        agreementRef: need('agreement-ref'),
        agreementVersion: need('agreement-version'),
        effectiveFrom: need('effective-from'),
        effectiveUntil: flags.get('effective-until') ?? null,
        authorizedPurposes: parseCsv(need('purposes'), 'purposes') as UsePurpose[],
        authorizedClassifications: parseCsv(need('classifications'), 'classifications') as DataClassification[],
        deIdentificationAuthorized: parseStrictBoolean(need('de-identification'), 'de-identification'),
        by: need('by'),
      });
      const recorded = await admin.record(input);
      out(
        `recorded: id=${recorded.id} tenant=${recorded.tenantId} ref=${recorded.agreementRef} version=${recorded.agreementVersion} ` +
          `from=${recorded.effectiveFrom} until=${recorded.effectiveUntil ?? 'open'} purposes=${recorded.authorizedPurposes.join(',')} ` +
          `classifications=${recorded.authorizedClassifications.join(',')} de_id=${String(recorded.deIdentificationAuthorized)} by=${recorded.createdBy}`,
      );
      return 0;
    }

    if (action === 'list') {
      const flags = parseFlags(rest, LIST_FLAGS);
      const rawTenant = flags.get('tenant');
      if (rawTenant === undefined) throw new TenantUseTermsError('invalid', '--tenant is required.');
      const tenantId = validateTenantId(rawTenant);
      const rows = await admin.list(tenantId);
      for (const row of rows) {
        out(
          `id=${row.id} ref=${row.agreementRef} version=${row.agreementVersion} from=${row.effectiveFrom} ` +
            `until=${row.effectiveUntil ?? 'open'} purposes=${row.authorizedPurposes.join(',')} ` +
            `classifications=${row.authorizedClassifications.join(',')} de_id=${String(row.deIdentificationAuthorized)} by=${row.createdBy}`,
        );
      }
      return 0;
    }

    throw new TenantUseTermsError('invalid', `Unknown tenant-use-terms command: ${action ?? '(none)'}`);
  } catch (error) {
    if (error instanceof TenantUseTermsError) {
      out(`refused: ${error.message}`);
      return 1;
    }
    throw error;
  }
}
