import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

function days(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : fallback;
}

/** After how many days the CRM marks a lead as late. */
export async function GET(request: Request) {
  const auth = requireApiUser(request);
  if (auth) return auth;
  return NextResponse.json({
    sla_new_days: days(process.env.CRM_SLA_NEW_DAYS, 3),
    sla_stale_days: days(process.env.CRM_SLA_STALE_DAYS, 7),
  });
}
