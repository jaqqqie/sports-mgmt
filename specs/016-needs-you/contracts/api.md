# Contracts: 016 "Needs you" on Home

## Database (migration `supabase/migrations/20261212000075_75_needs_you.sql`)

Two `security definer`, `stable`, `set search_path = ''` SQL functions, revoked from `public, anon, authenticated, service_role, api_service`, granted to `authenticated` only (as `app.my_family_events`, migration 74). Neither writes anything.

### `app.my_guardian_confirmations(p_at timestamptz default now())`

```sql
returns table (invite_id uuid, child_id uuid, child_name text, accepter_name text, accepted_at timestamptz)
```

Rows: every `app.guardian_invite i` with `i.child_id in (select authz.my_managed_child_ids())` and
`app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, p_at) = 'awaiting_confirmation'`.
`child_name` = `coalesce(c.preferred_name, c.first_name)`; `accepter_name` = `app.display_name(i.accepted_by_adult_id)`.
Order: `accepted_at, invite_id`. (Same rule as the notice target `confirm_acceptance`: `confirmable` in `apps/api/src/db/queries/notices.ts`.)

### `app.my_open_sign_ups(p_at timestamptz default now())`

```sql
returns table (season_id uuid, season_name text, org_name text, close_date date, code text, children jsonb)
```

One row per season `s` with window `w` (`app.registration_window`, `w.season_id = s.id`) where:
- `app.registration_state(s, w, p_at) = 'open'`;
- at least one qualifying child. A child `c` qualifies when `c.id in (select authz.my_active_child_ids())`, it has an `active` `app.season_registration` in another season of `s.organization_id`, and it has **no** `app.season_registration` row (any status) for `s`.

`children` = `jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(c.preferred_name, c.first_name)) order by name, id)` of the qualifying children. `org_name` = `app.organization.name`. Order: `close_date nulls last, season_name, season_id`. Drive the query from the caller's children's registrations (their orgs), then `registration_window_by_org`, not from every window.

## API

### `GET /v1/family/needs-you`

Profile gate only, like `GET /v1/family/events` (route in `apps/api/src/routes/family.ts`, query in `apps/api/src/db/queries/family.ts`). No query params. Two calls in one `asCaller` transaction.

Response (`NeedsYouResponse`, new, in `packages/contracts/src/api/family.ts`, exported from the contracts index):

```ts
export const NeedsYouConfirm = z.strictObject({
  kind: z.literal("confirm_guardian"),
  inviteId: Uuid,
  child: z.strictObject({ id: Uuid, name: z.string() }),
  accepterName: z.string(),
  acceptedAt: IsoDateTime,
});
export const NeedsYouSignUp = z.strictObject({
  kind: z.literal("season_sign_up"),
  seasonId: Uuid,
  seasonName: z.string(),
  orgName: z.string(),
  closeDate: IsoDate.nullable(),
  /** The season's registration link code: the button opens the page the link opens. */
  code: z.string().min(1),
  children: z.array(z.strictObject({ id: Uuid, name: z.string() })).min(1),
});
export const NeedsYouItem = z.discriminatedUnion("kind", [NeedsYouConfirm, NeedsYouSignUp]);
export const NeedsYouResponse = z.object({ items: z.array(NeedsYouItem) });
```

`items` = every `confirm_guardian` item (function order), then every `season_sign_up` item (function order). Nothing: `{ items: [] }`. No profile: today's `409 profile_required`; no token: `401`.

**Tables read under RLS by the route:** none (feature skill 5d). Both functions are definer reads bounded by `authz.my_managed_child_ids()` / `authz.my_active_child_ids()`.

**Schemas the new fields pass through on the way to the screen** (feature skill 5): `NeedsYouItem` → `NeedsYouResponse` → mobile `features/home/familyApi.ts` (`needsYou()`, parsed with `NeedsYouResponse`) → `queryKeys.needsYou` (`["family", "needs-you"]`) → `features/home/NeedsYou.tsx`. No notice, push or error-envelope change.

**Names printed:** the caller's own children's display names (Home's banner prints them today); the accepter's full name (the notice and the confirm page print it today); the org and season names (the sign-up page prints them today to anyone with the link).

## Mobile

### Routes

No new route. The buttons push existing Family-stack routes with `{ withAnchor: true }` (as `openNotice.ts`):

| Item | Push | Origin mark |
|---|---|---|
| `confirm_guardian` | `/(tabs)/kids/[childId]/confirm/[inviteId]` (`childId` = item child, `inviteId`) | `markOpenedFrom(childId, "home")` |
| `season_sign_up` | `/(tabs)/kids/sign-up?c=<code>` | `markOpenedFrom(code, "home")` |

`features/notices/origin.ts`: `markOpenedFrom(key, origin: "activity" | "home")`; `markOpenedFromActivity(key)` stays (calls it with "activity"); `consumeOrigin(key)` returns `"activity" | "home" | null`.
`features/notices/useOriginBack.tsx`: for `"home"`, every Back (GO_BACK, POP) pops the page, then `router.navigate("/(tabs)/home")` and `router.dismissAll()` (Home's stack back to Home, as Full schedule does); `headerLeft` is an `IconButton` with label **"Back"**, test id `back-to-home-origin`. `"activity"` unchanged.
`SignUpPage` calls `useOriginBack(code)` and spreads it into its `Stack.Screen` options (the confirm page already calls `useOriginBack(childId)`).

### Test ids

| Element | Test id |
|---|---|
| Section (loaded, with items) | `home-needs` |
| Section heading | `home-needs-heading` |
| Error box (failed read) | inside `home-needs`; the 014 `LoadError` ids |
| A row | `home-needs-row-confirm-<inviteId>`, `home-needs-row-signup-<seasonId>` |
| A row's text (one accessible element: sentence, then the org's name) | `home-needs-text-confirm-<inviteId>`, `home-needs-text-signup-<seasonId>` |
| A row's button | `home-needs-action-confirm-<inviteId>`, `home-needs-action-signup-<seasonId>` |
| Header Back on a page opened from Home | `back-to-home-origin` |

### Wording (`features/home/wording.ts`, `NEEDS`)

```ts
export const NEEDS = {
  heading: "Needs you",
  confirm: (child: string, accepter: string) => `${child} · ${accepter} accepted the guardian invite`,
  review: "Review",
  reviewSpoken: (child: string, accepter: string) => `Review ${accepter} for ${child}`,
  signUp: (children: string, season: string, closeDate: string | null) =>
    closeDate === null ? `${children} · ${season} sign-up is open` : `${children} · ${season} sign-up closes ${formatShortDate(closeDate)}`,
  signUpButton: "Sign up",
  signUpSpoken: (children: string, season: string) => `Sign up ${children} for ${season}`,
};
```

`children` is `listAnd(names)` (`@sm/domain`), names in the server's order.

### Row layout

A row is a box drawn like 014's `Row` (surface, hairline border, `radius.md`, `space.md`/`space.lg` padding), not a `Row` (a non-pressable `Row` is one accessible element, which would hide its button from VoiceOver). Inside: a text block read as one element (`accessible`, label = sentence, then org name for sign-ups) and one `Button variant="secondary"` with the spoken label above. Below font scale 1.3 the button sits beside the text; from 1.3 it goes under it (014's rule). Text capped at 2×.
