import { getDb } from './db';

const NEEDS_CHECK = new Set(['approved', 'queued', 'sent']);

export interface OutreachRefusal {
  status: 404 | 409;
  error: string;
}

/**
 * One rule for every route that moves an email draft forward: the lead must be
 * approved, not paused, and not on the do-not-contact list.
 * Returns null when the change is allowed.
 */
export function checkSequenceChange(id: unknown, nextStatus: string): OutreachRefusal | null {
  const row = typeof id === 'string' ? getDb().prepare(
    `SELECT l.status AS lead_status, l.pause_outreach AS paused,
            EXISTS (SELECT 1 FROM suppression x WHERE lower(trim(x.email)) = lower(trim(l.email))) AS suppressed
     FROM sequences s LEFT JOIN leads l ON l.id = s.lead_id WHERE s.id = ?`,
  ).get(id) as { lead_status: string | null; paused: number | null; suppressed: number } | undefined : undefined;

  if (!row) return { status: 404, error: 'Email draft not found' };
  if (!NEEDS_CHECK.has(nextStatus)) return null;
  if (row.suppressed) return { status: 409, error: 'This person is on the do-not-contact list' };
  if (row.paused) return { status: 409, error: 'Outreach is paused for this lead' };
  if (row.lead_status !== 'approved') {
    return { status: 409, error: 'Lead must be approved before outreach can be sent, queued, or approved' };
  }
  return null;
}
