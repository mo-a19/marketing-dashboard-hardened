import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { NextRequest } from 'next/server';

const dir = mkdtempSync(path.join(tmpdir(), 'dashboard-hardening-'));
const stateDir = path.join(dir, 'files');
const home = path.join(dir, 'openclaw');
Object.assign(process.env, {
  HERMES_DB_PATH: path.join(dir, 'test.db'),
  HERMES_STATE_DIR: stateDir,
  HERMES_OPENCLAW_HOME: home,
  HERMES_AGENT_WORKSPACE_DIR: path.join(home, 'workspace-main'),
  HERMES_ALLOW_POLICY_WRITE: 'true',
  HERMES_ALLOW_CRON_WRITE: 'true',
  HERMES_ALLOW_WORKSPACE_WRITE: 'true',
  AUTH_USER: 'admin_test',
  AUTH_PASS: 'super-secure-pass',
  API_KEY: 'test-api-key',
});
delete process.env.GOOGLE_AUTH_ALLOWED_EMAILS;
delete process.env.GOOGLE_AUTH_ALLOWED_DOMAINS;

type Handler = (request: NextRequest) => Promise<Response>;
type Auth = typeof import('./auth');
let auth: Auth;
let db: import('better-sqlite3').Database;
let closeDb: () => void;
const sessions: Record<string, string> = {};
const ids: Record<string, number> = {};

async function call(route: string, method: string, who: string | null, body?: unknown, query = '', headers: Record<string, string> = {}) {
  const handlers = await import(`../app/api/${route}/route`) as Record<string, Handler>;
  const response = await handlers[method](new NextRequest(`http://localhost/api/${route}${query}`, {
    method,
    headers: { ...(who ? { cookie: `hermes-session=${sessions[who] ?? who}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  return { status: response.status, data: await response.json() as Record<string, unknown>, headers: response.headers };
}

const statusOf = (table: string, id: string) =>
  (db.prepare(`SELECT status FROM ${table} WHERE id = ?`).get(id) as { status: string }).status;

before(async () => {
  auth = await import('./auth');
  const dbModule = await import('./db');
  db = dbModule.getDb();
  closeDb = dbModule.resetDbForTests;
});

beforeEach(() => {
  auth.ensureAuthTables();
  db.exec('DELETE FROM sessions; DELETE FROM users; DELETE FROM google_login_requests; DELETE FROM sequences; DELETE FROM leads; DELETE FROM suppression; DELETE FROM content_posts; DELETE FROM activity_log;');
  for (const role of ['admin', 'editor', 'viewer'] as const) {
    ids[role] = auth.createUser(`${role}_user`, 'a-long-password', role).id;
    sessions[role] = auth.createSession(ids[role]);
  }
  rmSync(home, { recursive: true, force: true });
  rmSync(stateDir, { recursive: true, force: true });
  mkdirSync(path.join(home, 'workspace-main'), { recursive: true });
  mkdirSync(stateDir, { recursive: true });
});

after(async () => {
  // The sync route starts a timer that would keep this process alive.
  (await import('./sync')).stopSync();
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

function addLead(id: string, over: Record<string, unknown> = {}) {
  const lead = { status: 'approved', email: `${id}@example.com`, pause_outreach: 0, ...over };
  db.prepare('INSERT INTO leads (id, status, email, pause_outreach) VALUES (?, ?, ?, ?)').run(id, lead.status, lead.email, lead.pause_outreach);
  db.prepare("INSERT INTO sequences (id, lead_id, status) VALUES (?, ?, 'pending_approval')").run(`mail-${id}`, id);
}

test('only admins can run sync, memory policy and cron changes', async () => {
  const attempts: [string, string, unknown][] = [
    ['sync', 'POST', undefined],
    ['memory-policy', 'POST', { default_ttl_days: 30 }],
    ['memory-alert-policy', 'POST', {}],
    ['cron', 'PUT', { id: 'job', action: 'toggle' }],
    ['cron/jobs', 'POST', { job: { id: 'job' } }],
    ['cron/jobs', 'DELETE', undefined],
    ['cron/templates', 'POST', { name: 'x' }],
  ];
  for (const [route, method, body] of attempts) {
    for (const who of ['viewer', 'editor']) {
      assert.equal((await call(route, method, who, body)).status, 403, `${who} ${method} ${route}`);
    }
    assert.notEqual((await call(route, method, 'admin', body)).status, 403, `admin ${method} ${route}`);
  }
});

test('a viewer cannot pause or resume outreach', async () => {
  assert.equal((await call('outreach/pause', 'POST', 'viewer', { paused: false })).status, 403);
  assert.equal((await call('outreach/pause', 'POST', 'editor', { paused: true })).status, 200);
});

test('nobody can approve email to a person who opted out, is paused or is not approved', async () => {
  addLead('ok');
  addLead('opted-out', { email: 'Stop@Example.com ' });
  db.prepare("INSERT INTO suppression (email, type) VALUES ('stop@example.com', 'opt_out')").run();
  addLead('paused', { pause_outreach: 1 });
  addLead('new', { status: 'new' });

  const ways: [string, string, (id: string) => unknown][] = [
    ['sequences', 'PATCH', (id) => ({ id, status: 'approved' })],
    ['crm', 'PATCH', (id) => ({ id, type: 'sequence', status: 'approved' })],
    ['automations/approve', 'POST', (id) => ({ id, type: 'email', action: 'approve' })],
  ];
  for (const [route, method, body] of ways) {
    for (const lead of ['opted-out', 'paused', 'new']) {
      assert.equal((await call(route, method, 'admin', body(`mail-${lead}`))).status, 409, `${route} ${lead}`);
      assert.equal(statusOf('sequences', `mail-${lead}`), 'pending_approval');
    }
    assert.equal((await call(route, method, 'admin', body('missing'))).status, 404, route);
    db.prepare("UPDATE sequences SET status = 'pending_approval'").run();
    assert.equal((await call(route, method, 'admin', body('mail-ok'))).status, 200, route);
  }
  // Saying no must stay possible.
  assert.equal((await call('sequences', 'PATCH', 'editor', { id: 'mail-opted-out', status: 'cancelled' })).status, 200);
});

test('an approval on the Automations page reaches the state file and is not faked', async () => {
  addLead('ok');
  writeFileSync(path.join(stateDir, 'sequences.json'), JSON.stringify([{ id: 'mail-ok', status: 'pending_approval' }]));
  assert.equal((await call('automations/approve', 'POST', 'editor', { id: 'mail-ok', type: 'email', action: 'approve' })).status, 200);
  assert.equal(JSON.parse(readFileSync(path.join(stateDir, 'sequences.json'), 'utf-8'))[0].status, 'approved');

  const again = await call('automations/approve', 'POST', 'editor', { id: 'mail-ok', type: 'email', action: 'approve' });
  assert.equal(again.status, 409);
  assert.equal((await call('automations/approve', 'POST', 'editor', { id: 'gone', type: 'content', action: 'approve' })).status, 409);
  assert.equal((await call('automations/approve', 'POST', 'editor', { id: 'mail-ok', type: 'email', action: 'delete' })).status, 400);
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM activity_log WHERE action IN ('approve', 'reject')").get() as { c: number }).c, 1);
});

test('hidden and secret workspace files cannot be read by typing their path', async () => {
  const workspace = path.join(home, 'workspace-main');
  mkdirSync(path.join(home, 'credentials'));
  mkdirSync(path.join(home, 'agents', 'main', 'agent'), { recursive: true });
  for (const file of ['.env', 'openclaw.json', 'openclaw.json.bak', 'credentials/key.json', 'agents/main/agent/auth-profiles.json']) {
    writeFileSync(path.join(home, file), 'TOP-SECRET');
    const result = await call('agents/workspace', 'GET', 'viewer', undefined, `?rootId=openclaw&path=${encodeURIComponent(file)}`);
    assert.equal(result.status, 400, file);
  }
  const agent = await call('agents/workspace', 'GET', 'viewer', undefined, '?rootId=agent:main');
  assert.ok(!JSON.stringify(agent.data).includes('auth-profiles'));

  writeFileSync(path.join(workspace, 'notes.md'), 'hello');
  assert.equal((await call('agents/workspace', 'GET', 'viewer', undefined, '?path=notes.md')).data.content, 'hello');
});

test('a link inside the workspace does not lead out of it', async () => {
  const outside = path.join(dir, 'outside');
  mkdirSync(outside, { recursive: true });
  writeFileSync(path.join(outside, 'private.md'), 'PRIVATE');
  symlinkSync(outside, path.join(home, 'workspace-main', 'link'), 'junction');

  assert.equal((await call('agents/workspace', 'GET', 'viewer', undefined, '?path=link/private.md')).status, 400);
  assert.equal((await call('agents/workspace', 'POST', 'editor', { path: 'link/sub/new.md', content: 'x' })).status, 400);
  assert.equal((await call('agents/workspace', 'DELETE', 'editor', undefined, '?path=link/private.md')).status, 400);
  assert.equal(readFileSync(path.join(outside, 'private.md'), 'utf-8'), 'PRIVATE');
  assert.equal((await call('agents/workspace', 'POST', 'editor', { path: 'sub/new.md', content: 'x' })).status, 200);
});

test('a new Google account waits for an admin, and a denied one is signed out', () => {
  assert.throws(() => auth.upsertGoogleUser('sub-1', 'stranger@example.com'), /pending admin approval/);
  auth.reviewGoogleLoginRequest('stranger@example.com', 'approve', 'viewer');
  const user = auth.upsertGoogleUser('sub-1', 'stranger@example.com');
  const token = auth.createSession(user.id);
  assert.ok(auth.validateSession(token));
  auth.reviewGoogleLoginRequest('stranger@example.com', 'deny');
  assert.equal(auth.validateSession(token), null);
});

test('a new password signs out old sessions but keeps the admin who changed it', async () => {
  assert.equal((await call('users', 'PATCH', 'admin', { id: ids.viewer, password: 'another-long-one' })).status, 200);
  assert.equal(auth.validateSession(sessions.viewer), null);

  const oldSession = auth.createSession(ids.admin);
  assert.equal((await call('users', 'PATCH', 'admin', { id: ids.admin, password: 'another-long-one' })).status, 200);
  assert.ok(auth.validateSession(sessions.admin));
  assert.equal(auth.validateSession(oldSession), null);
});

test('the last admin stays an admin, also when the API key asks', async () => {
  const key = { 'x-api-key': 'test-api-key' };
  assert.equal((await call('users', 'PATCH', null, { id: ids.admin, role: 'viewer' }, '', key)).status, 400);
  assert.equal((await call('users', 'DELETE', null, { id: ids.admin }, '', key)).status, 400);
  assert.equal((await call('users', 'PATCH', 'admin', { id: 9999, role: 'viewer' })).status, 404);
  // A bad password must not leave the role half changed.
  assert.equal((await call('users', 'PATCH', 'admin', { id: ids.viewer, role: 'admin', password: 'short' })).status, 400);
  assert.equal(auth.listUsers().find((user) => user.id === ids.viewer)?.role, 'viewer');
});

test('guessing passwords is slowed down, and strange input is not a crash', async () => {
  const from = (address: string) => ({ 'x-forwarded-for': address });
  const guess = (password: unknown, address: string) =>
    call('auth/login', 'POST', null, { username: 'viewer_user', password }, '', from(address));
  for (let i = 0; i < 8; i++) assert.equal((await guess('wrong', '192.0.2.1')).status, 401);
  const blocked = await guess('a-long-password', '192.0.2.1');
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal((await guess('a-long-password', '192.0.2.2')).status, 200, 'the real user elsewhere can still sign in');

  assert.equal((await guess({ $ne: '' }, '192.0.2.3')).status, 400);
  const damaged = await call('auth/login', 'POST', '%E0%A4%A', { username: 'editor_user', password: 'a-long-password' });
  assert.equal(damaged.status, 200, 'a damaged cookie must not block signing in');
});

test('the host lock accepts Tailscale addresses, not names that look like them', async () => {
  const { isHostAllowed } = await import('./host-lock');
  for (const host of ['localhost:3000', '127.0.0.1', '[::1]:3000', '100.101.102.103:3000', 'box.tail1.ts.net']) {
    assert.equal(isHostAllowed(host, 'local'), true, host);
  }
  for (const host of ['100.attacker.example', '100.1.2.3', '100.64.0.1.attacker.example', 'attacker.example', '']) {
    assert.equal(isHostAllowed(host, 'local'), false, host);
  }
  assert.equal(isHostAllowed('App.Example.com:443', 'app.example.com'), true);
});

test('a lead without a score can be saved, fields can be cleared and bad values are refused', async () => {
  addLead('ok');
  const saved = await call('leads', 'PATCH', 'editor', { id: 'ok', first_name: 'Ada', score: null, notes: '' });
  assert.equal(saved.status, 200);
  assert.equal((saved.data.lead as { notes: string | null }).notes, null);

  assert.equal((await call('leads', 'POST', 'editor', { status: 'nonsense' })).status, 400);
  assert.equal((await call('leads', 'POST', 'editor', { created_at: 'yesterday-ish' })).status, 400);
  assert.equal((await call('leads', 'POST', 'editor', { first_name: 'Grace' })).status, 200);
  assert.equal((await call('crm', 'PATCH', 'editor', { id: 'ok', tier: 'Z' })).status, 400);
  assert.equal((await call('crm', 'PATCH', 'editor', { id: 'ok', next_action_at: 'soon' })).status, 400);
  assert.equal((await call('crm', 'PATCH', 'editor', { id: 'missing', tier: 'A' })).status, 404);
  assert.equal((await call('content', 'PATCH', 'editor', { id: 'missing', status: 'ready' })).status, 404);
});

test('text in a memory policy falls back to the default instead of saving null', async () => {
  const result = await call('memory-policy', 'POST', 'admin', { default_ttl_days: 'abc', decay_half_life_days: 60 });
  const policy = result.data.policy as Record<string, unknown>;
  assert.equal(policy.default_ttl_days, 90);
  assert.equal(policy.decay_half_life_days, 60);
});

test('days around New Year are counted in the right week', async () => {
  const { isoWeekKey } = await import('./queries');
  assert.equal(isoWeekKey('2025-12-28'), '2025-W52');
  assert.equal(isoWeekKey('2025-12-29'), '2026-W01');
  assert.equal(isoWeekKey('2026-01-01'), '2026-W01');
  assert.equal(isoWeekKey('2027-01-01'), '2026-W53');
  assert.equal(isoWeekKey('2027-01-04'), '2027-W01');
});

test('the CRM page gets its late-lead limits, and a wrong setting is ignored', async () => {
  process.env.CRM_SLA_NEW_DAYS = '5';
  process.env.CRM_SLA_STALE_DAYS = 'soon';
  const result = await call('settings/crm', 'GET', 'viewer');
  assert.deepEqual(result.data, { sla_new_days: 5, sla_stale_days: 7 });
  assert.equal((await call('settings/crm', 'GET', null)).status, 401);
});

test('a workspace folder that does not exist is "not found", not a crash', async () => {
  rmSync(path.join(home, 'workspace-main'), { recursive: true });
  assert.equal((await call('agents/workspace', 'GET', 'viewer')).status, 404);
});
