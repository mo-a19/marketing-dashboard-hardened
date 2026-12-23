import { NextRequest, NextResponse } from 'next/server';
import { getContentPosts, updateContentStatus } from '@/lib/queries';
import { writebackContentStatus } from '@/lib/writeback';
import { requireApiEditor, requireApiUser } from '@/lib/api-auth';
import { requireUser } from '@/lib/auth';
import { logAudit } from '@/lib/audit';

const CONTENT_STATUSES = new Set(['draft', 'pending_approval', 'needs_review', 'ready', 'scheduled', 'published', 'rejected']);

export async function GET(req: NextRequest) {
  const auth = requireApiUser(req as Request);
  if (auth) return auth;
  const { searchParams } = req.nextUrl;
  const real = searchParams.get('real') === 'true';
  const posts = getContentPosts({
    status: searchParams.get('status') || undefined,
    platform: searchParams.get('platform') || undefined,
    pillar: searchParams.get('pillar') ? Number(searchParams.get('pillar')) : undefined,
    excludeSeed: real,
  });
  return NextResponse.json(posts);
}

export async function PATCH(req: NextRequest) {
  const auth = requireApiEditor(req as Request);
  if (auth) return auth;
  const actor = requireUser(req as Request);
  const body = await req.json();
  const { id, status } = body;
  if (!id || !status) {
    return NextResponse.json({ error: 'id and status required' }, { status: 400 });
  }
  if (typeof status !== 'string' || !CONTENT_STATUSES.has(status)) {
    return NextResponse.json({ error: 'Invalid content status' }, { status: 400 });
  }
  if (!updateContentStatus(id, status)) {
    return NextResponse.json({ error: 'Content not found' }, { status: 404 });
  }
  writebackContentStatus(id, status);
  logAudit({
    actor,
    action: 'content.update_status',
    target: `content:${id}`,
    detail: { status },
  });
  return NextResponse.json({ ok: true });
}
