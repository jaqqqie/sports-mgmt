# Implementation Plan: "Needs you" on Home (UI redo, slice b2)

**Branch**: `016-needs-you` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md) | **Gate auto-approved** (owner away overnight; RULES of 2026-12-12)

## Summary

A "Needs you" section on Home, between the banner and Next up, lists guardian acceptances waiting for this adult's confirmation and open season sign-ups for children who already play with the org. Each row has one outline button that opens today's page (Confirm new guardian; season sign-up). One new read, `GET /v1/family/needs-you`, over two definer functions. Back from the opened page returns to Home through the existing origin mark, extended with "home".

## Technical Context

**Language/Version**: TypeScript ~6.0; SQL (Supabase Postgres)
**Primary Dependencies**: as 015. **No new dependencies.**
**Storage**: Postgres. Two new `security definer` read functions; no schema change, no enum change.
**Testing**: pgTAP (`supabase/tests/database/102_needs_you.sql`); Vitest API integration (`apps/api/test/integration/family-needs-you.test.ts`); jest-expo component tests (`apps/mobile/test/screens/home-needs-you.test.tsx`, origin-back cases); one Maestro journey (`e2e/flows/home-016-01-needs-you-sign-up.yaml`).
**Target Platform**: iOS and Android phones, as today.
**Performance Goals**: one extra request on Home. Query time on seed data **unmeasured** (small: bounded by the caller's children and their orgs' windows).
**Constraints**: theme roles only; WCAG 2.1 AA; 2× text cap on rows; no native module.
**Scale/Scope**: 1 section, 1 endpoint, 2 functions, 2 small changes to shared navigation helpers.

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| I Tenant isolation | Both functions are bounded by `authz.my_managed_child_ids()` / `authz.my_active_child_ids()`; no table policy changes. pgTAP and the integration test prove another family (and a co-guardian who doesn't manage) sees nothing. |
| II Data minimization | Returns names the caller sees today (spec "Names printed"); no email or contact. The link code is the one capability a link already gives (spec Assumptions; release-blocker row for the owner). |
| V Guardians | Sign-ups follow every active guardian (any may register today); acceptances follow the managing guardian (only they may confirm today). |
| XI Accessibility | Row text one element, button another with a spoken label naming child and action; `expectAccessible` light/dark, phone/iPad, largest text; focus returns to the button. |
| XIII Mobile-first | Phone only. |
| III, IV, VI–X, XII | Not touched (no writes, no audit, no messages, payments or third parties). |

No violations.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Items: guardian acceptances to confirm, open sign-ups of orgs the child already plays with. Not admin acceptances (slice e). | spec "What Needs you holds" |
| D2 | Read the invite and window tables through definer functions, not the notices list. | A notice may be paged out, read or deleted; the invite's own status is the truth, and the notice target uses the same rule. |
| D3 | One endpoint, two functions, one transaction. | Each function has one rule and one pgTAP file section; the route only concatenates. |
| D4 | A sign-up row per season, naming all qualifying children. | One page serves all of them (the sign-up page lists every child). |
| D5 | Exclude children with any registration row for the season (withdrawn, removed). | Don't nudge a family back into a season they or the org ended. |
| D6 | Pages open in the Family stack (`withAnchor`), Back returns to Home via an origin mark "home". | The pages' exits are written for the Family stack; Activity does the same today. |
| D7 | No placeholder while loading; error box on failure. | spec Edge "Loading". |
| D8 | Outline buttons; the row is a box like `Row`, not `Row`. | One focal block and no filled button (owner look); a non-pressable `Row` hides its children from VoiceOver. |
| D9 | `packages/contracts/src/api/family.ts` (new) holds the schemas; the `home` area claims it and migration 75. | Family reads belong to Home; 015's family events schema stays in `schedules.ts` (not moved). |

## Project Structure

```
supabase/migrations/20261212000075_75_needs_you.sql          new: two functions + grants
supabase/tests/database/102_needs_you.sql                    new pgTAP
supabase/tests/database/010_catalog_guards.sql               pin: the granted-function lists (two) and their comment
packages/contracts/src/api/family.ts, api/index.ts           new schemas, export
apps/api/src/db/queries/family.ts, routes/family.ts          needsYou query + GET /family/needs-you
apps/api/test/integration/family-needs-you.test.ts           new (line 1: // areas: home, registration, guardian-invites)
apps/mobile/src/api/keys.ts                                  queryKeys.needsYou
apps/mobile/src/features/home/{familyApi,wording}.ts          needsYou(), NEEDS
apps/mobile/src/features/home/{NeedsYou,useNeedsYou}.tsx/ts  new section + hook
apps/mobile/src/features/home/HomeScreen.tsx                 insert between banner and Next up
apps/mobile/src/features/notices/{origin.ts,useOriginBack.tsx} "home" origin
apps/mobile/src/features/registration/SignUpPage.tsx         useOriginBack(code)
apps/mobile/test/fake-api/*                                  GET /v1/family/needs-you
apps/mobile/test/screens/home-needs-you.test.tsx             new
e2e/selection/areas.ts                                       home area: contracts family.ts, migration 75
e2e/runner/plans-016.ts (+ plans.ts), e2e/flows/home-016-01-needs-you-sign-up.yaml  journey
docs/release-blockers.md                                     row 31
```

## Risks

- **Origin mark keyed by code** for the sign-up page: a code never equals a child id (22-char base64url vs uuid), so the two key spaces don't collide.
- **Back to Home from the Family tab** relies on `usePreventRemove` as Activity's origin does today; proven by a component test and the phone journey.
- **Tests that pin Home's section order** (`home.test.tsx`) may need the new section in their fake API (default: no items, so absent).
