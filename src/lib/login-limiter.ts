const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000;
/** Failed logins allowed for one name from one address. */
export const MAX_FAILURES_PER_ADDRESS = 8;
/** Failed logins allowed for one name in total, because an address can be faked. */
export const MAX_FAILURES_PER_NAME = 100;

const failures = new Map<string, { count: number; resetAt: number }>();

function keys(request: Request, username: string): [string, number][] {
  const name = username.trim().toLowerCase().slice(0, 200);
  // The last entry is the one added by the nearest proxy.
  const address = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim().slice(0, 64) || 'direct';
  return [
    [`${address}|${name}`, MAX_FAILURES_PER_ADDRESS],
    [`*|${name}`, MAX_FAILURES_PER_NAME],
  ];
}

/** Seconds to wait before the next try, or 0 when a try is allowed. */
export function loginWaitSeconds(request: Request, username: string, now = Date.now()): number {
  let wait = 0;
  for (const [key, max] of keys(request, username)) {
    const entry = failures.get(key);
    if (entry && entry.resetAt > now && entry.count >= max) {
      wait = Math.max(wait, Math.ceil((entry.resetAt - now) / 1000));
    }
  }
  return wait;
}

export function recordLoginFailure(request: Request, username: string, now = Date.now()): void {
  if (failures.size >= MAX_KEYS) {
    for (const [key, entry] of failures) if (entry.resetAt <= now) failures.delete(key);
    // Still full: drop the oldest so memory stays limited.
    for (const key of failures.keys()) {
      if (failures.size < MAX_KEYS) break;
      failures.delete(key);
    }
  }
  for (const [key] of keys(request, username)) {
    const entry = failures.get(key);
    if (entry && entry.resetAt > now) entry.count += 1;
    else failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  }
}

export function clearLoginFailures(request: Request, username: string): void {
  failures.delete(keys(request, username)[0][0]);
}
