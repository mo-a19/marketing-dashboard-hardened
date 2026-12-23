import { NextResponse } from 'next/server';
import { createUser, deleteUser, getSessionToken, listUsers, requireAdmin, resetUserPassword, updateUserRole } from '@/lib/auth';
import { getDb } from '@/lib/db';

export const dynamic = 'force-dynamic';

type Role = 'admin' | 'editor' | 'viewer';

function normalizeRole(value: unknown): Role | null {
  if (value === 'operator') return 'editor';
  if (value === 'admin' || value === 'editor' || value === 'viewer') return value;
  return null;
}

export async function GET(request: Request) {
  try {
    requireAdmin(request);
    return NextResponse.json({ users: listUsers() });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'unauthorized') {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (msg === 'forbidden') {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }
    return NextResponse.json({ error: 'Failed to list users' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    requireAdmin(request);
    const body = (await request.json()) as { username?: string; password?: string; role?: string };
    if (!body.username || !body.password) {
      return NextResponse.json({ error: 'username and password required' }, { status: 400 });
    }
    const role: Role = normalizeRole(body.role) ?? 'editor';
    const user = createUser(body.username, body.password, role);
    return NextResponse.json({ user });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'unauthorized') return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    if (msg === 'forbidden') return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    if (msg.includes('UNIQUE')) return NextResponse.json({ error: 'Username already exists' }, { status: 409 });
    if (msg.includes('Username') || msg.includes('Password') || msg.includes('Invalid role')) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json({ error: 'Failed to create user' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = requireAdmin(request);
    const body = (await request.json()) as { id?: number; role?: string; password?: string };
    if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 });

    if (!getDb().prepare('SELECT 1 FROM users WHERE id = ?').get(body.id)) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    // Check everything first, so a bad password does not leave a half-done change.
    if (body.password && (typeof body.password !== 'string' || body.password.length < 10)) {
      return NextResponse.json({ error: 'Password must be at least 10 characters' }, { status: 400 });
    }

    if (body.role) {
      const normalizedRole = normalizeRole(body.role);
      if (!normalizedRole) return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
      updateUserRole(body.id, normalizedRole);
    }

    if (body.password) {
      resetUserPassword(body.id, body.password, admin.id === body.id ? getSessionToken(request) : null);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'unauthorized') return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    if (msg === 'forbidden') return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    if (msg.includes('Cannot remove the last admin')) return NextResponse.json({ error: msg }, { status: 400 });
    if (msg.includes('Password') || msg.includes('Invalid role')) return NextResponse.json({ error: msg }, { status: 400 });
    return NextResponse.json({ error: 'Failed to update user' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    requireAdmin(request);
    const body = (await request.json()) as { id?: number };
    if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 });
    if (!getDb().prepare('SELECT 1 FROM users WHERE id = ?').get(body.id)) return NextResponse.json({ error: 'User not found' }, { status: 404 });
    deleteUser(body.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'unauthorized') return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    if (msg === 'forbidden') return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    if (msg.includes('Cannot remove the last admin')) return NextResponse.json({ error: msg }, { status: 400 });
    return NextResponse.json({ error: 'Failed to delete user' }, { status: 500 });
  }
}
