# Marketing Dashboard – Hardened

A self-hosted dashboard for a marketing team: leads (CRM), email outreach, content planning, approvals, numbers and scheduled jobs in one place. This version fixes problems with permissions, private files, email opt-outs and wrong numbers, and adds tests that prove each fix.

**Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · SQLite · Playwright**

![Approvals page refusing an email with a clear reason](docs/approvals.png)

## What I fixed

**Access**
- Roles are now enforced on the server. Syncing, memory rules and scheduled jobs are for admins only, and a read-only user can no longer pause or resume outreach.
- Hidden and secret files in agent folders cannot be opened by typing their path, and links cannot lead out of a folder.
- New Google accounts wait for an admin's approval when no allowed list is set.
- Password guessing is slowed down, and a strange request no longer crashes the login.
- A new password or a denied account ends the old sessions at once, and the last admin cannot be removed.
- The host lock only accepts real Tailscale addresses, and the app sends standard security headers.

**Outreach and data**
- An email cannot be approved for a person who opted out, is paused or is not approved yet. All three approval paths share one rule.
- An approval from the Automations page is now saved to the state file, so the next sync does not undo it.
- A lead without a score can be saved, fields can be cleared, and wrong values are refused instead of being silently replaced.
- Weekly numbers around New Year are counted in the right week.

**Screens and setup**
- When the server says no, the page shows the reason. Before, it said "approved" anyway.
- The CRM pipeline chart shows its bars, the search icon no longer covers the text, and the limits for late leads work.
- `pnpm build` works on Windows as well.
- Packages are updated: `pnpm audit` reports no known problems.

The tests for these fixes are in [`src/lib/hardening.test.ts`](src/lib/hardening.test.ts).

![CRM page with pipeline, tasks and leads](docs/crm.png)

## Run it

You need Node.js 20.11 or newer and pnpm 10.

```bash
pnpm install --frozen-lockfile
pnpm env:bootstrap
pnpm dev
```

Before the first start, open `.env.local` and change `AUTH_USER`, `AUTH_PASS` and `API_KEY`. Then open `http://localhost:3000`.

To look around with example data, run `pnpm exec tsx scripts/seed.ts`.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

GitHub runs all of these on every push, plus a check for known package problems.

## Configuration

Copy [`.env.example`](.env.example) to `.env.local` through `pnpm env:bootstrap`, then replace all seed secrets.

### Required

| Variable | Purpose |
|---|---|
| `AUTH_USER` | Initial admin username |
| `AUTH_PASS` | Initial admin password, minimum 10 characters |
| `API_KEY` | API and webhook authentication |
| `AUTH_COOKIE_SECURE` | Set `true` on HTTPS deployments |

### Runtime and host boundaries

| Variable | Default | Purpose |
|---|---|---|
| `HERMES_STATE_DIR` | `./state` | Local SQLite and runtime state |
| `HERMES_OPENCLAW_HOME` | `~/.openclaw` | Default OpenClaw home |
| `HERMES_HOST_LOCK` | `local` | Restrict accepted hosts |
| `HERMES_ALLOW_POLICY_WRITE` | `false` | Allow policy file changes |
| `HERMES_ALLOW_CRON_WRITE` | `false` | Allow cron file changes |
| `HERMES_ALLOW_WORKSPACE_WRITE` | `false` | Allow agent workspace changes |
| `CRM_SLA_NEW_DAYS` / `CRM_SLA_STALE_DAYS` | `3` / `7` | Days before a lead is marked late |

Multi-instance discovery uses `HERMES_OPENCLAW_INSTANCES`, a JSON array documented in [`.env.example`](.env.example).

## Not tested

- Real Google sign-in, and the outside services (Plausible, Google Analytics, Gmail, Mailchimp, X, LinkedIn, Telegram). They need private accounts.
- A real OpenClaw agent. Its files are imitated in the tests.
- The limit on login attempts is kept in memory, so it starts again when the server restarts and is not shared between several servers.

## License

[MIT](LICENSE). Based on [Marketing Dashboard](https://github.com/builderz-labs/marketing-dashboard).
