# 059 — Sign in with Apple and Google

**Lane:** full — sign-in, two new outside services, new dependencies (rules I, IX; ADR 0004)

**Status: brief only. Nothing is built.** Written unattended on 2026-12-25 at the owner's request
(onboarding hook-ups, item 8). Each open point carries Claude's recommendation; the owner decides.
The build cannot start until the owner has done the checklist below. Stacked on
`058-terms-acceptance`.

## What and why

The sign-in screen shows "Continue with Apple" and "Sign in with Google". Both answer "Coming soon.
Sign in with your email for now." Parents expect them to work, and they remove the wait for an email
code. This would make both real, beside the email code, which stays.

## Done when

- A1. On an iPhone, "Continue with Apple" shows Apple's own sheet and signs the person in. A new
  person goes to profile setup; a returning one goes where sign-in sends them today.
- A2. "Sign in with Google" does the same with Google's sheet, on iPhone and Android.
- A3. Someone who already signs in with an email code, and uses Apple or Google with **the same
  address**, lands in the same account: same children, same roles. No second account.
- A4. Someone who hides their address with Apple gets a new account under Apple's relay address and
  is told so once, with a way back ("Already have an account? Sign in with your email").
- A5. An invite sent to an address can only be accepted by a sign-in whose address matches, however
  the person signed in (ADR 0025, unchanged).
- A6. Cancelling either sheet returns to the sign-in screen with no error.
- A7. Sign out, sign out everywhere, the 30-day limit, Face ID unlock and the 18+ step work the same
  for every way of signing in.
- A8. A build that cannot offer a provider (the free "personal" build; Android for Apple) does not
  show that button.

## Out of scope

- Passwords, phone-number sign-in, Facebook or any other provider.
- Linking or unlinking providers from Account. Changing an account's email.
- Apple sign-in on Android (it needs a web redirect flow; a different feature).

## Open points, with Claude's recommendation

1. **Same email, existing account (linking).** Recommend: rely on Supabase's rule that a sign-in
   from a provider with a **verified** email joins the existing user with that email. *Unmeasured:*
   this must be proven on the local stack before the plan is final (a spike: make an email-code
   user, sign in with a test identity token for the same address, expect one `auth.users` row and
   the same `sub`). If it does not hold, stop and re-plan; never merge accounts in our own code.
2. **Apple "Hide My Email".** The relay address is a different address, so it is a different
   account, and no invite will match it. Recommend: allow it, treat it as a new account, and show
   one plain line on profile setup when the address ends in `privaterelay.appleid.com` (A4). Do not
   try to match people by name or phone. Email we send to a relay address needs our sending domain
   registered with Apple (owner checklist).
3. **A second sign-in step for admins.** The work-state note says "admin MFA still required". It was
   removed on 2026-12-20 (ADR 0026), so there is nothing to keep. Recommend: no extra step.
4. **Both together or Apple first.** Apple's review rule 4.8 requires an equivalent private option
   wherever a third-party sign-in such as Google is offered; Sign in with Apple is the usual way to
   meet it. Recommend: ship both in one release; if only one is ready, ship Apple alone, never
   Google alone on iPhone.
5. **Names.** Apple gives the name only the first time a person authorises the app. Recommend:
   prefill profile setup from it when present (as 055 does from create account), never store it
   before the person saves their profile.
6. **Create account screen.** Recommend: leave it email only for now; the buttons live on sign-in.
   A person who taps Apple or Google has not ticked the terms box, so they have no acceptance row
   (058) and are covered by 058's later "ask everyone without the current version".
7. **Deleting an account.** Apple requires that deleting an account also revokes the Apple sign-in.
   Recommend: add it to release blocker 4 (in-app deletion); not part of this build.
8. **Libraries.** Recommend `expo-apple-authentication` (Expo's own) and
   `@react-native-google-signin/google-signin`. Both are native code, so both need a new build.
   *Unmeasured:* that the Google library's free version supports the id-token-with-nonce flow that
   Supabase needs on Expo SDK 58 / React Native 0.88; check in the spike before the plan is final.
9. **Testing.** Apple's and Google's sheets cannot be driven by the phone flows. Recommend: logic
   tested with fakes in jest and with test identity tokens against the local stack; one manual pass
   on a real iPhone and a real Android phone recorded in the brief; a release-blockers row for it.

## What only the owner can do (before the build starts)

Plain words; none of this can be done by Claude or the co-developer's agents.

1. **Apple team.** On the Apple Developer account that signs the TestFlight build (the co-member's
   team): turn on "Sign in with Apple" for the app's identifier (and the beta identifier if it
   differs). Tell me the team ID is unchanged.
2. **Apple email relay.** In the same account, under "Sign in with Apple for Email Communication",
   register the domain our sign-in and notice emails are sent from, so mail to hidden addresses
   arrives.
3. **Google.** In Google Cloud Console, create a project (or pick ours), set up the OAuth consent
   screen (app name, support email, privacy policy link — the real privacy text is release blocker
   work from 058), and create three OAuth clients: **Web**, **iOS** (our bundle identifier) and
   **Android** (our package name and the signing key's SHA-1). Give me the three client IDs. They
   are not secrets.
4. **Hosted Supabase (staging, later production).** In Authentication → Providers: enable Apple and
   enter our bundle identifier(s) as the client IDs; enable Google and enter the Web client ID and
   its secret, with the iOS and Android client IDs as additional allowed IDs. Check that linking
   accounts by verified email is left on. The Google secret stays in the dashboard; it never goes in
   the repo or the app.
5. **New build.** After the code merges: a new TestFlight build (native modules and the Apple
   entitlement change), and a new Android build.
6. **Decide** points 1–9 above, or say "as recommended".

## What changes (when built)

- **Data:** none of ours. Supabase adds an identity row per provider to its own `auth.identities`.
- **API:** none expected: the API already trusts any Supabase session (ADR 0004). *To confirm in the
  plan:* every place that reads the caller's email (`app.invite_address_state`, ADR 0025) behaves
  the same for a provider sign-in, including `email_confirmed_at`.
- **Screens:** `(auth)/sign-in.tsx` (the two buttons do something; hidden where unavailable);
  `(onboarding)/profile.tsx` (relay-address line; name prefill).
- **App:** `apps/mobile/src/auth/sign-in.ts` gains `signInWithApple()` and `signInWithGoogle()`,
  each ending in Supabase `signInWithIdToken({ provider, token, nonce })`; `app.config.ts` gains the
  Apple entitlement and the Google plugin, by build variant.
- **Local stack:** `supabase/config.jsonc` `auth.external.apple` / `google` for tests only.
- **Docs:** new ADR (draft below); ADR 0004 amended to point at it; release-blockers rows.

## Plan (outline; to be completed after the owner's answers and the spike)

- Spike first (points 1 and 8), on the local stack and a development build. Nothing hosted.
- Tests first: one account for the same verified address; a relay address makes a new account; an
  invite for address A is refused to a provider sign-in with address B; cancel is not an error;
  buttons hidden by variant and platform; sign-out and the session check unchanged.
- Rules: I (no change to who can read what; the email-match rule is re-proven for provider
  sign-ins); II (no new fields of ours; the name is not stored before profile save); IX (the ADR
  below lists exactly what Apple and Google receive: nothing about children); secrets (only public
  client IDs in the app; the Google secret lives in Supabase).

## Draft ADR (would be `docs/adr/0034-sign-in-with-apple-and-google.md`)

> # 0034. Sign in with Apple and Google
>
> - Status: Proposed (drafted 2026-12-25 in specs/059-apple-google-sign-in; not accepted)
> - Feature: specs/059-apple-google-sign-in
>
> ## Context
>
> - Sign-in is by email code or link only (ADR 0004). The restyled sign-in screen shows Apple and
>   Google buttons that do nothing.
> - Every invite is bound to a sign-in email (ADR 0025). The second sign-in step for admins was
>   removed (ADR 0026).
> - Principle IX: each outside service that receives personal data is listed in an ADR with exactly
>   what it receives and why.
>
> ## Decision
>
> - **Native sheets, Supabase session.** The app asks Apple (`expo-apple-authentication`, iPhone
>   only) or Google (`@react-native-google-signin/google-signin`, iPhone and Android) for an
>   identity token with a one-time nonce, and exchanges it with Supabase `signInWithIdToken`. No
>   browser redirect, no provider token stored by us. The session that results is an ordinary
>   Supabase session: storage, the per-statement session check, sign-out, the 30-day limit and Face
>   ID unlock are those of ADR 0004.
> - **Email code stays** and remains the only way on builds that cannot offer a provider.
> - **One person, one account, by verified email.** A provider sign-in whose verified email equals
>   an existing user's email is that user (Supabase's identity linking). We never merge accounts in
>   our own code and never match on name or phone.
> - **Apple's hidden address is a separate account.** It matches no existing account and no invite.
>   The person is told once, and can sign in with their email instead.
> - **Invites are unchanged.** `app.invite_address_state` compares the caller's confirmed email,
>   whatever the sign-in method.
> - **What each provider receives.** Apple and Google learn that this person uses the app and when
>   they sign in. We send them nothing about children, organizations or teams. We receive: a stable
>   subject id, the email (or Apple's relay address) and whether it is verified, and from Apple, on
>   first authorisation only, the name, which is used to prefill profile setup and stored only when
>   the person saves their profile.
> - **Secrets.** The app holds only public client IDs. The Google client secret lives in Supabase's
>   settings.
> - **Apple first-class.** Google is never offered on iPhone without Apple beside it (App Review
>   4.8).
>
> ## Alternatives considered
>
> - **Browser-based OAuth through Supabase:** a redirect hop and tokens in URLs, which ADR 0004
>   already rejected for links; a worse experience than the native sheets.
> - **Our own account merging for relay addresses:** guessing identity from name or phone would let
>   one person into another's family data.
> - **Apple on Android:** needs the web flow; deferred.
>
> ## Consequences
>
> - Two native dependencies and an entitlement: every release needs builds that include them.
> - The provider sheets cannot be automated: a manual check on real phones before each release that
>   touches sign-in.
> - Account deletion (release blocker 4) must also revoke the Apple sign-in.
> - Email to relay addresses needs our sending domain registered with Apple.
> - Unverified at drafting: Supabase's linking behaviour for id-token sign-ins and the Google
>   library's nonce support on this SDK; both are the spike's job, and this ADR is not accepted
>   until they are measured.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Brief written (2026-12-25). No build, no pull request, by the owner's instruction.
- [ ] Owner: checklist and decisions
- [ ] Spike (points 1 and 8)
- [ ] Plan completed, then the full lane as usual

### Changed after approval

### Deferred
