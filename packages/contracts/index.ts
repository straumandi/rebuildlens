// Browser-side contracts. Types and validators are generated from the canonical Rust JSON
// Schemas by `pnpm contracts:generate`; this module only turns validation into typed values
// or actionable errors. Validate every payload once at the boundary, then use the types.
// Imported Turbo summaries are Turbo's format; the local engine validates them.
import { ContractError } from './response.mjs';
import type { CaptureList, Report } from './generated/types';
import {
  type Validator,
  validateApiError,
  validateCaptureList,
  validateReport,
} from './generated/validators.js';

export type * from './generated/types';

export const REPORT_SCHEMA_VERSION = 1;

export { ContractError } from './response.mjs';

function parse<T>(validator: Validator<T>, subject: string, data: unknown): T {
  if (validator(data)) return data;
  const issue = validator.errors?.[0];
  const where = issue
    ? ` at ${issue.instancePath || 'the top level'} (${issue.message ?? 'invalid'})`
    : '';
  throw new ContractError(
    `${subject} did not match the expected format${where}. Use the same RebuildLens version for the CLI and this page.`,
  );
}

export function parseReport(data: unknown, subject = 'The report'): Report {
  if (
    typeof data === 'object' &&
    data !== null &&
    'schemaVersion' in data &&
    data.schemaVersion !== REPORT_SCHEMA_VERSION
  ) {
    throw new ContractError(
      `${subject} uses report format ${JSON.stringify(data.schemaVersion)}. This RebuildLens build reads format ${REPORT_SCHEMA_VERSION} only.`,
    );
  }
  return parse(validateReport, subject, data);
}
export const parseCaptureList = (data: unknown): CaptureList =>
  parse(validateCaptureList, 'The capture list', data);
/** Error bodies are optional context; a malformed one yields null rather than a second error. */
export const apiErrorMessage = (data: unknown): string | null =>
  validateApiError(data) ? data.error : null;
