# 0026. No admin second sign-in step

- Status: Accepted (2026-12-20, owner-approved)
- Date: 2026-12-20
- Feature: specs/026-no-second-sign-in
- Supersedes: [0011](0011-admin-mfa.md). Amends [0004](0004-authentication.md) and [0010](0010-scopes-and-admin-memberships.md).

## Context

- Since 002, org admins, treasurers, registrars and league admins had to set up a passkey or authenticator app and pass a
  check every 7 days before any admin read or write (`authz.mfa_fresh()` in every permission gate). The constitution's
  "Admin authentication" constraint required it.
- The owner decided to drop it (roadmap 6c, 2026-12-20). The rules constraint was removed (rules v2.1.0). On staging, the
  step stood between every admin and every admin screen, and it brought release blockers we no longer want to carry:
  - a real-device passkey check
  - the RP domain choice
  - the auth server's missing MFA rate limit
  - a support process for a sole admin who lost their phone
- The owner chose removing the feature over switching it off: no dormant security code to maintain.

## Decision

- Everyone signs in the same way (ADR 0004: email code or magic link). Holding a permission through an active
  membership, team assignment or league membership is enough to use it. No gate reads a check, a factor or the JWT's `aal`.
- Migration 82 drops the machinery:
  - the `app.mfa_factor`, `app.mfa_check` and `app.mfa_failure` tables, and the `app.mfa_kind` type
  - every MFA function, and the reset commands (co-admin `reset-mfa`, operator `mfa:reset`)
  - `authz.mfa_fresh()`
  - the `needs_mfa` columns of `app.role` and `app.permission`, and the `admin_mfa.manage` permission rows
- The API has no `/v1/mfa/*` routes. The app has no passkey library and no `webcredentials` associated domain.
- History stays: the `admin.mfa_*` audit entries and `admin_mfa_*` notices already written are kept and still shown. Their
  enum labels stay, because Postgres cannot drop an enum label in place.
- Factors already stored by the auth server (gotrue) are left alone: nothing reads them, and touching hosted auth settings
  or rows could only risk sign-in.

## Alternatives considered

- **Switch it off and keep the code** (no permission needs the check): smaller now, but it leaves reset, enrolment and
  lockout code live without a purpose. It would also keep a meaningless `needs_mfa` in the role model and keep shipping
  the passkey library. The owner rejected it.
- **Re-confirm only before sensitive actions** (payouts, role changes): not asked for; a possible later brief.

## Consequences

- An admin account is as strong as its email inbox. Anyone who can read the admin's email can sign in and act as admin.
  The audit trail and the notices to co-admins are the remaining checks.
- These release blockers close as moot:
  - 7: real-device passkeys
  - 8: the RP ID choice
  - 11: the lockout gap
  - 14: the gotrue MFA rate limit
  - 15: the support process for a sole admin with a lost phone
- Release blocker 9 keeps only its LISTEN-connection part.
- New role rows no longer state whether they need MFA (`ops.define_role` lost `p_needs_mfa`).
