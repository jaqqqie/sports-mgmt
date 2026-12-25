# 058 — Record who agreed to the Terms and Privacy Policy, which version, and when

**Lane:** full — consent, a new table with access rules, a new personal record (rules I, II, VII)

**Approval:** the owner approved this brief in advance on 2026-12-25 for an unattended run. Every
question below was answered by Claude, not the owner; each is listed so the owner can overrule it at
the pull request. Branch is stacked on `057-alerts-switch` (not merged when this was written).

## What and why

Create account will not continue until the box "I agree to the Terms of Service and Privacy Policy,
and confirm I am a parent or legal guardian" is ticked, but the tick is thrown away. This change
records it: per adult, with the version of the wording and the time. The real legal text does not
exist yet (the sheets show a placeholder), so the placeholder gets a version of its own and a release
blocker. Item 6 of the onboarding hook-ups. Nothing changes on screen, so there is no mockup.

## Done when

- A1. A new person who ticks the box, signs in with their code and saves their profile has one
  acceptance row: their adult id, version `account.terms.placeholder.v1`, and the time.
- A2. If the acceptance cannot be saved, profile setup does not move on; it shows its usual failure
  message and trying again works (the profile is not made twice).
- A3. The acceptance belongs to the address the box was ticked for: a sign-in with another address
  records nothing. It is forgotten on sign-out and when a code is asked for from the sign-in screen.
- A4. An adult can read only their own acceptance rows. Nobody can change or delete a row; a row
  goes only when the adult's account is deleted. Checked for two organizations' people.
- A5. The API and database refuse a version they do not know.
- A6. The placeholder wording cannot change without a new version (a test holds the two together).
- A7. People with no row (everyone who exists today, and anyone who reaches profile setup without
  the box: the sign-in screen, a link, the app restarted in between) are **not** asked now.

## Out of scope

- Asking existing users, or asking again when the text changes. Written down below and in release
  blockers; not built.
- The real legal text. The line on the sign-in screen ("By continuing you agree…") records nothing.
- Showing the acceptance anywhere in the app. No change to `GET /v1/me`.

## What should happen later (not built; release blockers)

- **Real text:** when counsel supplies it, the text replaces the placeholder under a new version
  (`account.terms.v1`), and the placeholder version stays in the accepted list only as history.
- **Everyone without the current version is asked once on opening the app**, before anything else,
  with the same sentence and links, and cannot go on without agreeing (they can sign out). This
  covers today's users, people who skipped the box, and every later change of text.

## What changes

- **Data:** new table `app.terms_acceptance` (append-only, access rules, in the persona × table
  matrix). Purpose: proof of who agreed to which terms and when. Sensitivity: ordinary account data.
- **API:** `POST /v1/me/terms-acceptance`.
- **Screens:** none visibly. `(auth)/create-account.tsx` keeps the tick; `(onboarding)/profile.tsx`
  sends it.
- **Docs:** ADR 0009 proposed amendment; release-blockers rows.

## Questions, answered by Claude for the owner

1. **A new table or `app.consent_event`?** A new table. `consent_event` is channel × purpose × phone
   for messages (ADR 0009); terms are per adult, not per phone.
2. **One version or one each for Terms and Privacy?** One. The box is one sentence covering both
   documents and the guardian statement; one version names that whole bundle.
3. **When is it saved?** Right after the profile is saved, because an adult row does not exist
   before then. The tick waits in memory, like 055's names.
4. **Saved together with the profile in one step?** No: a separate small call, so the profile
   command and its tests stay untouched. Profile setup does not move on until it has succeeded.
5. **An audit entry too?** No. Rule IV's list does not include it, and the row itself is the record.
6. **Is a row kept when the account is deleted?** No, it goes with the adult, as consent rows do.
   For counsel: whether proof of acceptance must outlive the account (added to release blockers).
7. **People who never saw the box** get no row and are not blocked (A7); the later ask covers them.

## Plan

**Approach.** Mirror `consent_event`: an append-only table written only by one command function,
reached through one API route, fed by an in-memory value from create account. Not built: any read
route, any prompt, any change to profile creation.

**Interfaces (exact).**

- `@sm/contracts` (`packages/contracts/src/api/account.ts`):
  - `export const TERMS_VERSION = "account.terms.placeholder.v1";`
  - `export const ACCEPTED_TERMS_VERSIONS = [TERMS_VERSION] as const;`
  - `export const AcceptTermsRequest = z.object({ version: z.enum(ACCEPTED_TERMS_VERSIONS) });`
- Migration `supabase/migrations/20261225000101_101_terms_acceptance.sql`:
  - `app.terms_acceptance (id bigint generated by default as identity primary key, adult_id uuid not
    null references app.adult (id) on delete cascade, terms_version text not null, accepted_at
    timestamptz not null default now())`, index on `(adult_id, accepted_at desc)`.
  - RLS on; `terms_acceptance_select` for `authenticated` using `adult_id = authz.current_adult_id()`;
    `grant select` to `authenticated` only; no insert/update/delete grants to any app role.
  - The same forbid-update/delete/truncate triggers as `consent_event` (delete allowed only by the
    cascade from the adult).
  - `app.accept_terms(p_version text) returns void`, security definer, `search_path = ''`: needs an
    adult profile (`app.require_actor()`); refuses a version not in `('account.terms.placeholder.v1')`
    with `SM009`; inserts one row; calling it again with the same version for the same adult writes
    nothing (so a retry is safe). `grant execute` to `authenticated`.
- API: `POST /v1/me/terms-acceptance`, body `AcceptTermsRequest`, runs as the caller, `204`.
  Unknown version → the usual validation error. No profile → `profile_required`.
- Mobile:
  - `apps/mobile/src/ui/legalContent.ts`: `export const LEGAL_VERSION = TERMS_VERSION`.
  - `apps/mobile/src/onboarding/termsAccepted.ts` (in memory only): `setTermsAccepted(email: string,
    version: string): void`, `termsAcceptedFor(email: string | null): string | null`,
    `clearTermsAccepted(): void`; same address rule as `accountDraft.ts`.
  - `create-account.tsx`: on a sent code, `setTermsAccepted(address, LEGAL_VERSION)`.
  - `api.acceptTerms(body: AcceptTermsRequest)` in `apps/mobile/src/api/client.ts`.
  - `profile.tsx`: after the profile is created (or already exists), if `termsAcceptedFor(email)` is
    set, `await api.acceptTerms(...)`; a failure is handled like a failed save and stops there; on
    success `clearTermsAccepted()`.
  - `clearTermsAccepted()` wherever `clearAccountDraft()` is called in `auth/session.tsx` and
    `(auth)/sign-in.tsx`.

**Rules kept.**

- I: RLS on the new table with a policy through `authz`; added to the persona × table matrix and the
  catalog guards; the write goes through a command function and the API.
- II: purpose and sensitivity stated above; nothing logged (the version is not personal; no body
  logging is added).
- IV: no covered change; rows cannot be edited or deleted by any application role.
- VII: per adult, with timestamp and wording version; the version is tied to the text by a test.
- XI/XIII: no screen changes.

**Tests first** (a separate agent):

- pgTAP: own-row read only, with people from two organizations; no insert/update/delete/truncate by
  `authenticated` or `api_service`; cascade on adult delete; `accept_terms` needs a profile, refuses
  an unknown version, and is safe to repeat; matrix and catalog guard entries.
- API integration (`// areas:` line 1): 204 and one row; unknown version refused; no profile refused;
  a second adult cannot see the first's row; repeat writes one row.
- Contracts: `AcceptTermsRequest` accepts the current version only.
- Mobile: create account keeps the tick for the address; profile setup sends it once, stops on
  failure and succeeds on retry without a second profile; another address or no tick sends nothing;
  forgotten on sign-out and on a sign-in-screen code request; the wording-and-version test (A6).

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Tests first, by a separate agent (pgTAP `135_terms_acceptance.sql`, API `terms-acceptance.test.ts`, contracts `terms.test.ts`, mobile `terms-accepted`, `terms-wording`, `terms-acceptance`); all failed before the build because the table, function, route and module were missing
- [x] Build (database + API, then mobile), by a second agent
- [x] `scripts/verify --quick`
- [x] Code review and security review; one fix round (below)
- [ ] Full check, once — **did not finish** (2026-12-25). Database reset, lint, advisors and pgTAP passed; 115 of 116 API test files passed (the new one included). `rosters-isolation.test.ts` had six tests hit the 15-second limit (no assertion failed; rosters are not touched here) and passed 9 of 9 when rerun alone. The check stops at the first failing stage, so the phone tests never ran. The owner decided on 2026-12-25 not to run it a second time: the full phone suite has not run on this change, and later full runs are relied on to catch anything. Run instead: the four phone tests through sign-in and profile setup (`us1-01-signin-code`, `us1-02-magic-link`, `us1-07-age-gate`, `us2-02-link-signed-out`), all passed, light mode on iPhone 15. No phone test goes through create account.
- [x] ADR 0009 proposed amendment; release-blockers rows 58–60
- [x] Commit, push, pull request (#100)

Review round (2026-12-25). Security review: nothing that must be fixed; no way found to read another adult's row or to write one except through `app.accept_terms`. Code review: three findings. Fixed:

- The wording test read only the checkbox's screen-reader label, so the sentence people see could change without a new version: it now reads the shown sentence too.
- After a failed save of the acceptance, a correction to the name or phone was thrown away on the retry: the retry now sends it as a change to the profile (test).
- A refusal that a retry cannot change (an API without the route or the version) trapped a new person on profile setup: they now move on without a row (test). Release order is written in release blocker 58.
- Unticking the box after the code was sent did not take the tick back: it does now (test).
- No test held the limits of the delete exception in `audit.forbid_mutation()`: one now proves a delete from inside another trigger is still refused on `audit.entry`.

Not fixed, with reasons:

- A tick is lost if the profile saves, the acceptance fails and the person closes the app; and an existing adult who ticks the box on create account gets no row. Both are repaired by asking everyone without the current version (release blocker 59, not built), which the owner asked to keep out of this change.
- The tick is tied to an address, not a person (someone who types another person's address, on the same phone, in the same app run). Inherent in recording after sign-in; the same rule as the names and phone (055).

### Changed after approval

- A2 narrowed: profile setup waits and retries only for failures a retry can fix (offline, server errors). A lasting refusal moves on without a row.
- `audit.forbid_mutation()` is replaced in migration 101 to let the adult-delete cascade through for the new table; the plan said "the same triggers" and did not name this.
- `app.accept_terms` locks the adult row so two calls at once write one row.

### Deferred

- Release blockers 58 (real text and release order), 59 (ask everyone without the current version), 60 (counsel: must proof outlive the account).
