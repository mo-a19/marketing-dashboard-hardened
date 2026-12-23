# Changelog

All notable changes to this project will be documented in this file.

The format is based on Keep a Changelog, and this project follows Semantic Versioning.

## [Unreleased]

### Security
- Server-side role checks for sync, memory rules, scheduled jobs and pausing outreach.
- One rule for hidden agent files, used by listing, reading and writing; links cannot leave the folder.
- Google accounts need approval when no allowed list is set. **Existing setups that relied on open sign-up must set `GOOGLE_AUTH_ALLOWED_EMAILS` or `GOOGLE_AUTH_ALLOWED_DOMAINS`, or approve people in Settings.**
- Login attempt limit, ended sessions after a password change, protected last admin, stricter host lock, security headers.

### Fixed
- Email approvals respect opt-outs, pauses and lead status everywhere, and are written back to the state files.
- Lead validation, ISO weeks around New Year, memory rules with text values, CRM late-lead limits.
- Pages show the server's reason when an action is refused.
- The production build works on Windows.

## [0.2.0] - 2026-03-04

### Added
- MIT release scaffolding (`LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, third-party notices).
- Playwright E2E baseline and CI gates for unit + E2E checks.

### Changed
- Added route-level API auth checks for defense-in-depth on protected routes.
- Added configurable host lock (`HERMES_HOST_LOCK`) with secure local-first default for OpenClaw workflows.
- Hardened template safety by removing org-specific residue and sanitizing seeded/demo data.

### Security
- Remediated production dependency audit findings via `minimatch` override and verified clean `pnpm audit`.
