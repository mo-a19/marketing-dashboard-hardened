export const LEAD_STATUSES = new Set([
  'new', 'validated', 'approved', 'contacted', 'replied',
  'interested', 'booked', 'qualified', 'rejected', 'disqualified',
]);
const LEAD_TIERS = new Set(['A', 'B', 'C']);

/** In all of these, null means "clear the field" and undefined means "not valid". */
const isEmpty = (value: unknown) => value === null || (typeof value === 'string' && !value.trim());

export function asNullableString(value: unknown, maxLen: number): string | null | undefined {
  if (isEmpty(value)) return null;
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : undefined;
}

export function asNullableInt(value: unknown, opts: { min: number; max: number }): number | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const n = Math.trunc(value);
  return n < opts.min || n > opts.max ? undefined : n;
}

export function asNullableIsoDate(value: unknown): string | null | undefined {
  if (isEmpty(value)) return null;
  if (typeof value !== 'string') return undefined;
  const date = new Date(value.trim());
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function asNullableTier(value: unknown): string | null | undefined {
  if (isEmpty(value)) return null;
  if (typeof value !== 'string') return undefined;
  const tier = value.trim().toUpperCase();
  return LEAD_TIERS.has(tier) ? tier : undefined;
}

export function asStatus(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const status = value.trim();
  return LEAD_STATUSES.has(status) ? status : undefined;
}

export function validateEmail(value: unknown): string | null | undefined {
  if (isEmpty(value)) return null;
  if (typeof value !== 'string') return undefined;
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : undefined;
}
