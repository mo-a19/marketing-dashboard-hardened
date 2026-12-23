import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function getAgentWorkspaceRoot(): string {
  const configured = process.env.HERMES_AGENT_WORKSPACE_DIR?.trim();
  const fallback = path.join(os.homedir(), 'workspace');
  return path.resolve(configured || fallback);
}

export const WORKSPACE_MAX_FILE_BYTES = 512 * 1024;

const ALLOWED_EXTS = new Set([
  '.md',
  '.txt',
  '.json',
  '.yml',
  '.yaml',
  '.csv',
  '.tsv',
  '.toml',
]);

const HIDDEN_NAMES = new Set(['node_modules', 'credentials', 'state', 'logs', 'sessions', 'sandboxes', 'sandbox']);
/** OpenClaw keeps gateway tokens and AI provider keys in these files, and in their backups. */
const SECRET_FILE = /^(openclaw|auth|auth-profiles|secrets?|credentials)\.json/;

/** True for anything the file list leaves out. Reading and writing must use the same rule. */
export function isHiddenWorkspacePath(relPath: string): boolean {
  return path.posix.normalize(relPath.replaceAll('\\', '/')).split('/').filter(Boolean).some((segment) => {
    const name = segment.toLowerCase();
    return (name.startsWith('.') && name !== '.') || HIDDEN_NAMES.has(name) || SECRET_FILE.test(name);
  });
}

/** False when a link inside the workspace leads out of it. A new file counts by its nearest folder. */
export function staysInsideRoot(root: string, absPath: string): boolean {
  let current = absPath;
  while (!fs.existsSync(current)) {
    // A link to something missing would create a file outside.
    if (fs.lstatSync(current, { throwIfNoEntry: false })) return false;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
  const realRoot = fs.realpathSync(root);
  const real = fs.realpathSync(current);
  return real === realRoot || real.startsWith(realRoot + path.sep);
}

export function isAllowedWorkspaceWritePath(relPath: string): boolean {
  const p = String(relPath || '').trim();
  if (!p) return false;
  if (p.includes('\0')) return false;
  if (path.isAbsolute(p)) return false;

  // Normalize to prevent path traversal.
  const normalized = path.posix.normalize(p.replaceAll('\\', '/'));
  if (normalized.startsWith('../') || normalized === '..') return false;

  if (isHiddenWorkspacePath(normalized)) return false;

  const ext = path.posix.extname(normalized).toLowerCase();
  return ALLOWED_EXTS.has(ext);
}

export function resolveWorkspacePath(root: string, relPath: string): string | null {
  const p = String(relPath || '').trim();
  if (!p) return null;
  if (p.includes('\0')) return null;
  if (path.isAbsolute(p)) return null;

  const normalized = path.posix.normalize(p.replaceAll('\\', '/'));
  if (normalized.startsWith('../') || normalized === '..') return null;

  // Use platform path.resolve and then enforce root prefix.
  const resolved = path.resolve(root, normalized);
  const rootResolved = path.resolve(root);
  if (resolved === rootResolved) return null;
  if (!resolved.startsWith(rootResolved + path.sep)) return null;
  return resolved;
}

