# Implementation Plan: First sign-in email works the first time

**Branch**: `024-first-sign-in-email` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/024-first-sign-in-email/spec.md`

## Summary

Supabase Auth sends a never-seen address the **Confirm signup** email when "Confirm email" is on, and the **Magic Link** email otherwise and to everyone afterwards. Hosted projects have "Confirm email" on; local had it off and declared only the Magic Link template, so the first-time path was untested and staging's Confirm signup template was left as stock (no code, a browser link).

The fix has three parts and no app or API code:

1. `supabase/config.jsonc`: `auth.email.enable_confirmations: true` and a `confirmation` template that points at the **same file** and subject as `magic_link`.
2. Tests on the real local Auth: a brand-new address requests a code the way the phone does (`POST /otp`), the email is read from Mailpit, and the code and the link token each give a session.
3. `scripts/staging/check-auth-email.mjs`: a read-only comparison of a hosted project's sign-in email settings with the repo, plus the docs that make it a required step.

## Technical Context

**Language/Version**: Node 22 (ESM script, no new dependency); JSONC config; Vitest for tests

**Primary Dependencies**: Supabase Auth (GoTrue) on the local stack; Supabase Management API (`GET /v1/projects/{ref}/config/auth`) for the hosted check

**Storage**: none

**Testing**: Vitest unit (`apps/api/test/unit`) and integration (`apps/api/test/integration`, area `auth`) against the local stack and Mailpit

**Target Platform**: local stack, hosted Supabase projects (staging now, production later)

**Project Type**: mobile + API monorepo; this feature touches config, tests, one script, docs

**Constraints**: the check never writes and never prints a secret; simulators are off, so no phone flow is run

**Scale/Scope**: 1 config file, 1 script, 2 test files changed/added, `scripts/verify` template-mount check, 2 docs

## Research (measured 2026-12-19)

| # | Question | Finding | How |
|---|---|---|---|
| R1 | Which email does a new address get with "Confirm email" on? | The Confirm signup one (`user_confirmation_requested`), then Magic Link on any later request (`user_recovery_requested`). | Hosted staging auth log; local Auth log after the change. |
| R2 | Does our template work in the Confirm signup slot? | Yes. `{{ .Token }}` and `{{ .TokenHash }}` are filled; `verifyOtp({email, token, type:"email"})` and `verifyOtp({token_hash, type:"email"})` both return a session for a brand-new address. | Local spike, two new addresses, one by code and one by token hash. |
| R3 | Does the test harness still work with it on? | Personas use the admin `generateLink({type:"magiclink"})`, which the staging seed already ran against a hosted project with "Confirm email" on. `scripts/verify --quick` (unit + pgTAP) passed with the change. The API integration files: see the plan gate note (run `VERIFY_E2E=0 scripts/verify`). | Code read; seed history; runs. |
| R4 | Can `supabase config diff` be the hosted check? | No, not alone. It reports `enable_confirmations`, subjects, and would report code length/expiry, but it does **not compare template bodies**: with the local Magic Link body replaced by one line, it reported no body difference. The body is what broke. | Scratch copy of `supabase/` with a changed template, `config diff --workdir`. |
| R5 | What does staging hold today? | `enable_confirmations` true (correct); Confirm signup subject "Confirm your email address" (not ours); body not readable by `config diff`, but the log's browser-style `GET /verify` shows it holds a confirmation URL. | `config diff`; auth log. |

Not measured: the Management API's exact field names. Expected from its published shape: `mailer_autoconfirm`, `mailer_otp_length`, `mailer_otp_exp`, `mailer_subjects_confirmation`, `mailer_subjects_magic_link`, `mailer_templates_confirmation_content`, `mailer_templates_magic_link_content`. The script treats a missing field as "could not read" (a failure, never a pass), and the first real run against staging settles the names (task in stage 6, needs the owner's token).

## Design

### Config (FR-001, FR-002, FR-004, FR-005)

```jsonc
"enable_confirmations": true,
"template": {
  "magic_link":   { "subject": "Your sign-in code", "content_path": "./supabase/templates/magic_link.html" },
  "confirmation": { "subject": "Your sign-in code", "content_path": "./supabase/templates/magic_link.html" }
}
```

One file serves both, so they cannot drift. `apps/api/test/unit/auth-config.test.ts` pins: confirmations on; both templates present with equal subject and equal `content_path`; the body has `{{ .Token }}`, the contracts builder's href, and no `{{ .ConfirmationURL }}` or `http(s)://` link.

`scripts/verify`'s `templates_fresh` only looks for the Magic Link mount in Kong. It gains the Confirm signup mount (name read from the running container during implementation), since a stale mount brings back the stock link-only email locally.

### Tests on real Auth (FR-001 to FR-003, SC-002)

New `apps/api/test/integration/first-sign-in-email.test.ts` (`// areas: auth`). Each case uses a fresh `@example.test` address and asks for a code with the publishable key exactly as the app does (`signInWithOtp({ email, options: { shouldCreateUser: true } })`), then reads the message from Mailpit's API (`MAILPIT_URL` from the stack):

1. First email: exactly one message, subject "Your sign-in code", a 6-digit code, one link and it is the app link; no `http` link. The code signs in.
2. First email: the link's token hash signs in.
3. Returning address (signed in once already): the next email has the same shape and its code signs in.
4. New address that ignores the first email: a second emailed request, made after the 60 s resend spacing (`max_frequency`), gives a code that signs in, and the first code is refused. The test waits 61 s. (Changed in stage 4, 2026-12-19: the plan first used the admin `generateLink` for the second request to avoid the wait. On real Auth that leaves a never-confirmed address's first emailed code valid, so it does not stand in for the phone's resend.)

Mailpit reading: a small helper in the integration folder (the e2e runner has one in `e2e/runner/mailpit.ts`; the API package cannot import from `e2e`, so the few lines are written again, not shared).

### Hosted check (FR-006, SC-003)

`scripts/staging/check-auth-email.mjs`, run as `node scripts/staging/check-auth-email.mjs [--ref <project ref>]`.

- Reads the repo side from `supabase/config.jsonc` and the template file. The project ref comes from `--ref`, else `supabase/.temp/project-ref` (written by `supabase link`).
- Reads the hosted side with one `GET https://api.supabase.com/v1/projects/<ref>/config/auth`, bearer `SUPABASE_ACCESS_TOKEN` from the environment. No other request; no write verb exists in the file (a unit test greps for it).
- Compares, and prints one line per setting: `ok` or `DIFFERENT` with what the repo expects. Bodies are compared after normalising line endings and outer whitespace; on a difference it prints whether the hosted body has a code placeholder and whether it has a confirmation URL, never the whole body.
- Exit 0 only when every setting was read and matches. Exit 1 on any difference. Exit 2 when it could not check: no token (it says where to make one: supabase.com/dashboard/account/tokens), no ref, a non-200 answer, or an expected field missing.
- Never prints the token or the response.

The comparison is a pure exported function (`compareAuthEmail(repo, hosted)`), unit-tested in `apps/api/test/unit/staging-auth-email-check.test.ts` with made-up responses: all equal; stock Confirm signup; confirmations off; wrong expiry; a missing field.

It is not part of `scripts/verify` (it needs a network login and a hosted project).

**Credential the owner supplies** (only to run the check on staging, not for any test): `SUPABASE_ACCESS_TOKEN`, a personal access token typed into the shell, not stored in the repo.

### Docs (FR-007)

- `docs/staging.md` step 3: item 4 names both templates as one required action and says what goes wrong if Confirm signup is missed; a new last item runs the check; "Not verified without the cloud" loses the line this feature settles.
- `docs/release-blockers.md`: a new row, "run the sign-in email check against the real project after its dashboard setup; it must pass", and a note for the two log follow-ups from the spec.

## Constitution Check

- II, IX (data minimisation, no child data to third parties): the check reads auth settings only; it prints addresses of no one. Pass.
- XI (accessibility): no screen changes. Pass.
- XIII (mobile-first): no client change. Pass.
- Workflow: `scripts/verify` stays the only definition of green; the new integration file carries its `// areas:` line (ADR 0012). Pass.

No ADR: nothing here outlives the feature beyond a config value already implied by hosted projects.

## Project Structure

```text
supabase/config.jsonc                                        (changed)
scripts/verify                                               (templates_fresh covers both mounts)
scripts/staging/check-auth-email.mjs                         (new)
apps/api/test/unit/auth-config.test.ts                       (changed)
apps/api/test/unit/staging-auth-email-check.test.ts          (new)
apps/api/test/integration/first-sign-in-email.test.ts        (new)
apps/api/test/integration/_mailpit.ts                        (new helper)
docs/staging.md, docs/release-blockers.md                    (changed)
```

## Phone flows not run (simulators off)

Flows in which the phone itself asks for a code for a new address now receive the Confirm signup email locally. Its content is identical, so no flow change is expected; the list of those flows goes in the wrap-up to run when simulators return.

## Risks

- The Management API field names are unmeasured until the owner runs the check with a token; a wrong name shows as "could not check" (exit 2), not as a false pass.
- The staging dashboard fix is the owner's step; until it is done a new address on staging still gets the stock email.
