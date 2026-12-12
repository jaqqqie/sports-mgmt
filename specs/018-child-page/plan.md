# Implementation Plan: Child page (UI redo, slice c)

**Branch**: `018-child-page` (stacked on `017-schedule-month`) | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md) | **Plan auto-approved (owner's overnight rule)**

## Summary

The Family tab's child page is reordered around the child's next event: switcher, header, Next up card (the page's one focal block), quick actions (Team chat, Schedule), Teams & seasons (with 016's open sign-ups), Guardians, and a More options page holding Activity and Leave. Two new routes in the Family stack (`kids/[childId]/more`, `kids/chat/[teamId]`). **No server change**: every part reads an existing endpoint (016's needs-you read included).

## Technical Context

**Language/Version**: TypeScript ~6.0. **Dependencies**: no new ones. **Storage**: none. **Testing**: jest-expo component tests and stack simulation; one Maestro journey; flow edits.
**Constraints**: theme roles only; 2× cap on card text (as `BannerCard.tsx`); no `ui/` change (shared area).
**Scale/Scope**: 1 page rewritten, 1 new page, 1 new thin route, ~5 new components in `features/children`, `SeasonsCard` restyled, `LeaveAction` exit changed, `chat/lostAccess.ts` one new context.

## Reconciled with 016/017 (2026-12-12, on `017-schedule-month` 22bc41b)

The drafts were written against `main` before 016 and 017 landed. Checked against the code on the base branch:

| Draft said | Code says | Change |
|---|---|---|
| 016's `useNeedsYou`, `NeedsYouResponse`, `NEEDS.signUp*` | all present (`features/home/useNeedsYou.ts`, `packages/contracts/src/api/family.ts`, `features/home/wording.ts`); `NamedChild` has `id` | FR-007 built as drafted (T014 not skipped). Sign-up line wording is `NEEDS.signUp` without the children prefix (`signUpLine` in `features/children/wording.ts`), the button's spoken label is 016's `NEEDS.signUpSpoken` with this child's display name. |
| Switcher: "display name; two equal names show First Last" | 017 already has this rule as `chipNames` (`features/home/ChildChips.tsx`) and uses `FilterButton` for its chips (017 D3) | The switcher reuses `chipNames` and `FilterButton`; no new naming rule. |
| "+ Add" a `FilterButton` | `FilterButton` has no spoken-label prop and always exposes `selected`; changing it is a `ui/` (shared-area) change | "+ Add" is an outline `Button` (label "+ Add", spoken "Add a child"). |
| See schedule per row uses the row's team id | `GET /v1/children/{id}/registrations` sends the team's name and staff only, no id | The row's team id comes from the child's schedules read by `registrationId` (as 011's Next box matched it); no team item → no link. No server change. |
| `useChildSchedules` returns `query.data` | only `SeasonsCard` used it | It now returns the query (the card needs pending and error states); `NextBox`/`NextBoxFor` deleted, `nextLine` kept. `NEXT_BOX` keeps only `seeSchedule`. |
| `lostRoom("family")` → `setGoneNotice(CHAT.lost)` | `setGoneNotice` is `features/admin/goneNotice.ts`, which the Family list already shows | As drafted. |
| 017 added `expo-calendar` and `AddToCalendar` on Schedule | not on the child page | Nothing to reconcile; the child page adds no native module. |
| `useRefreshOnFocus` on 016's read | `useNeedsYou` already refreshes on focus | The child page reuses it (one shared cache with Home). |
| Router mock: `setParams` a no-op | existing screens (`invite/accept`, `admin-invite/accept`, `RegistrationsList`) call it and their tests rely on it doing nothing | The mock now records `setParams` calls in `harness.setParams` (no param change); the switcher tests apply the change with `changeParams`. |

## Decided while building (overnight, 2026-12-12)

| # | Decision | Why |
|---|---|---|
| D11 | *Decided overnight:* a failed schedules read shows the 014 error box in the card's place (a 404 shows nothing); a failed rooms read hides only Team chat | 014's rule (each part its own error box); `loading-states.test.tsx` holds every part to it |
| D12 | *Decided overnight:* with teams but nothing to come, the quick actions follow the first team the server sends | the spec's "card's team" has no card then; the team still has a schedule and a chat |
| D13 | *Decided overnight:* "+ Add" opens Add child over the child page (push), not over the Family list | Add child's own exit is `back()`: the parent comes back to the page they were on, where the switcher now lists the new child |
| D14 | *Decided overnight:* Next up and the quick actions share one file (`ChildNextCard.tsx`) instead of two | they read the same query and share the `Go` opener type |
| D15 | *Decided overnight:* the team line of a Teams & seasons row shows the team name alone ("3rd–4th Navy"), not "Team: …" | the row leads with it (AS-7); the label above the season line says what it is |
| D16 | *Decided overnight:* `a11y-01-tour.yaml` is not edited | its child stop (Sam, no team) still passes with unchanged ids; More options at the largest text is covered by `child-more.test.tsx` (`expectAccessible` x2 text) and the release-blocker dark/xxxl pass |
| D18 | *Decided overnight:* a switch keeps the page's Back target: opened from a notice or Home's Needs you, Back after a switch still goes there (`useOriginBack` reads the origin once) | the switch adds no page; Back means "where I came from", as before the switch |
| D17 | *Decided overnight:* `nav-04` scrolls the child's Activity page (More options › Activity) instead of the child page | the child page lost its five-item Activity preview and is no longer taller than the phone for that seed |

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| I Tenant isolation | No new read; every read is today's, already isolation-tested. |
| II Data minimization | No new data shown: the born line shows the date today's Details card shows; no roster for guardians (spec FR-005). |
| V Guardians | Every guardian sees the same page; controls still come from the server's `can.*` (GuardianList, LeaveAction, Withdraw unchanged). |
| VI Safe communication | Team chat opens today's team room (guardians only; no adult–minor channel). |
| XI Accessibility | Switcher buttons expose `selected`; card is one accessible element with a full label; 2× cap; `expectAccessible` light/dark/iPad/largest; VoiceOver pass in release blockers. |
| XIII Mobile-first | Phone only. |
| III, IV, VII, VIII, IX, X, XII | Not touched. |

No violations.

## Decisions

| # | Decision | Why (one line) |
|---|---|---|
| D1 | *Decided overnight:* no Roster quick action | no guardian roster read; showing other children to parents is a Principle II call for the owner |
| D2 | *Decided overnight:* "Sign up for open season" from 016's needs-you read, filtered to this child | the read exists on the base branch; a per-child read would duplicate it |
| D3 | *Decided overnight:* switcher swaps the child in place with `router.setParams` | Back keeps meaning "the Family list"; no stack growth when hopping between siblings |
| D4 | *Decided overnight:* switcher only with 2+ children; Family list stays the tab root | keeps every flow waiting for `kids-title` and the landing table of 015 FR-002 |
| D5 | *Decided overnight:* Activity preview moves behind More options › Activity | short page; Activity reachable in two taps (SC-002) |
| D6 | *Decided overnight:* Leave from More options exits with `dismissTo("/(tabs)/kids")`; hand-off-first with several guardians goes `back()` to the child page and announces today's sentence | `navigate` from a deeper page is not a pop (stack-sim model); the guardian list is on the child page |
| D7 | *Decided overnight:* Team chat in the Family stack via a thin route `kids/chat/[teamId]` (`RoomScreen context="family"`) | ADR 0021: a screen reachable from more than one tab gets a thin route file per stack |
| D8 | *Decided overnight:* the Next up card uses `accent`/`onAccent` like Home's banner card | one focal block per screen, already contrast-checked in both themes |
| D9 | *Decided overnight:* the per-row Next box (`NextBox`) is removed; `useChildSchedules` and `nextLine` stay in `features/schedules/NextBox.tsx` | the card shows the soonest event; each row keeps See schedule (`next-see-schedule`) |
| D10 | *Decided overnight:* no grade on the header | no read returns it to a guardian (spec FR-011) |

## Where today's parts go (FR-001, SC-002)

| Today | New place | Taps from the child page |
|---|---|---|
| After-Register card | same, top | 0 |
| Avatar, name, "Goes by" | header (no avatar: the switcher names the child), born line | 0 |
| Details card (first, last, preferred, date of birth) | name heading + born line show all four; the Edit page shows them as fields | 0 |
| Edit details | **Edit** in the header (`child-edit`) | 1 |
| Seasons card rows, Withdraw, "To withdraw, ask …" | Teams & seasons rows | 0 / 1 |
| Next box (per team) | Next up card (soonest) + See schedule per row | 0 / 1 |
| Guardians, invite, limit, remove, hand off, open invites | Guardians (unchanged) | 0 / 1 |
| Activity preview + See all | More options › Activity (full page) | 2 |
| Leave as guardian | More options › Leave as guardian | 2 |
| (new) Team chat, sign-up for open season, sibling switch | quick action, Teams & seasons row, switcher | 1 |

## Project Structure

```text
apps/mobile/src/app/(tabs)/kids/[childId]/index.tsx   # rewritten: composes the parts below
apps/mobile/src/app/(tabs)/kids/[childId]/more.tsx    # NEW: More options page
apps/mobile/src/app/(tabs)/kids/chat/[teamId].tsx     # NEW: RoomScreen context="family"
apps/mobile/src/app/(tabs)/kids/_layout.tsx           # no change: More options sets its own title with <Stack.Screen options={{ title: "More options" }} /> (as activity.tsx does); RoomScreen sets title "" itself
apps/mobile/src/features/children/
├── ChildSwitcher.tsx      # NEW (FilterButton per child + "+ Add")
├── ChildHeader.tsx        # NEW (name, born line, Edit)
├── ChildNextCard.tsx      # NEW (soonest next; empty; placeholder; error) + ChildQuickActions (Schedule, Team chat) (D14)
├── ChildSignUps.tsx       # NEW (016 sign-up rows for this child)
├── soonest.ts             # NEW pure: pick the soonest `next` over items (date, startTime, team name)
└── wording.ts             # NEW: CHILD_PAGE strings (below)
apps/mobile/src/features/registration/SeasonsCard.tsx  # restyle rows (team first, Registered label, See schedule; NextBox out)
apps/mobile/src/features/registration/wording.ts       # SEASONS.title "Teams & seasons"; SEASONS.registered "Registered"; SEASONS.none
apps/mobile/src/features/schedules/NextBox.tsx         # drop the NextBox component; keep useChildSchedules, nextLine
apps/mobile/src/features/guardians/LeaveAction.tsx     # D6 exits
apps/mobile/src/features/chat/lostAccess.ts            # RoomContext + "family"; lostRoom("family") -> setGoneNotice(CHAT.lost); dismissTo("/(tabs)/kids")
e2e/selection/areas.ts                                 # `${T}/kids/chat/**` -> chat, before the kids rules (next to `${T}/home/chat/**`)
```

## Wording (new strings; everything else is today's)

| Where | Text |
|---|---|
| Page title (header) | `"Child profile"` (kept) |
| Born line | `"Born April 2, 2016"` (`formatDate`), `" · Goes by Avie"` appended when set |
| Edit | visible `"Edit"`, spoken `"Edit details"` (today's label) |
| Switcher add | visible `"+ Add"`, spoken `"Add a child"` |
| Card eyebrow | `"Next up"` (as Home's `HOME.nextUp`) |
| Card lines | `"Game · Sat, Dec 19 · 9:00 AM"` (kind word + `dayLabel` + `timeLabel`/`timeRange`), `"<team> · <eventTitle>"`, place, `"Arrive 8:30 AM"` (`arriveLine`), cancelled `cancelledLine`, `"Then: <nextLine(nextOpen)>"` |
| Card empty | title `"Nothing scheduled"`, body `SCHEDULE_EMPTY_BODY` |
| Quick actions | `"Team chat"`, `"Schedule"`; spoken `"Team chat, <team>"`, `"Schedule, <team>"` |
| Teams & seasons | heading `"Teams & seasons"`; status `"Registered"`; link `"See schedule"` (`NEXT_BOX.seeSchedule`); none `"Not signed up for a season yet."` |
| Sign-up row | `"<season> sign-up closes <Jan 15, 2028>"` / `"<season> sign-up is open"`, org under it, button `"Sign up"`, spoken `"Sign up <child> for <season>"` (016 `NEEDS.signUpSpoken`) |
| More options | row `"More options"`; page heading `"More options"`; row `"Activity"` |

## Test ids (new)

`child-switcher`, `child-switch-<childId>`, `child-switch-add`, `child-born`, `child-next-card`, `child-next-empty`, `child-next-then`, `child-quick-schedule`, `child-quick-chat`, `child-signup-<seasonId>`, `child-signup-action-<seasonId>`, `child-seasons-none`, `child-more`, `child-more-heading`, `child-more-activity`. Kept: `child-heading`, `child-edit`, `child-registered-*`, `child-seasons-card`, `child-seasons-heading`, `child-season-row`, `child-season-*`, `next-see-schedule`, `child-invite*`, `child-leave`, `leave-*`, `child-activity-*` (on the Activity page). Gone: `child-activity-section`, `child-activity-see-all`, `next-box-<registrationId>`, `next-heading`, `next-event`, `next-open`, `next-empty`.

## Navigation contract

As spec. Stack-simulation tests (`apps/mobile/test/stack-sim.ts`, new file `apps/mobile/test/screens/child-page-stack.test.tsx`):
1. `[kids, kids/A]` + switcher tap → `setParams` → `[kids, kids/B]`; Back → `[kids]`.
2. `[kids, kids/A, kids/A/more]` + Leave → `dismissTo("/(tabs)/kids")` → `[kids]`.
3. `[kids, kids/A, kids/chat/T]` + lost room → `[kids]` with the gone notice shown on the Family list.
4. `[kids, kids/A, kids/A/more]` + hand-off-first with several guardians → `back()` → `[kids, kids/A]`.

## Test plan

- **Component** (rewrite `apps/mobile/test/screens/child-profile.test.tsx`; keep its FR-019/020/014/023/021/offline cases, retarget the details case to the header and born line, move the FR-027 "latest 5" case to `child-activity.test.tsx`'s full page and assert the More options path): US1 AS-1…AS-10, FR-013.
- **Component, new** `apps/mobile/test/screens/child-next-card.test.tsx`: AS-4/5/6 (soonest across two teams, cancelled with "Then:", none, no team, Team chat hidden when not in rooms, quick-action targets via `eventHref`/`where.schedule`).
- **Component, new** `apps/mobile/test/screens/child-more.test.tsx`: More options page, Activity row target, LeaveAction exits (D6).
- **Unit, new** `apps/mobile/test/unit/child-soonest.test.ts` for `soonest.ts`.
- **Rewrite**: `child-seasons.test.tsx`, `child-seasons-team.test.tsx` (Registered label, team-first rows, See schedule per row, no Next box), `next-box.test.tsx` (delete: replaced by `child-next-card.test.tsx`; list the removed cases in its replacement's header), `leave.test.tsx` (D6 exits), `scroll-and-repress.test.tsx`, `loading-states.test.tsx` (child page placeholders), `schedule-stack.test.tsx` and `leaving-015.test.tsx` (grep for `next-see-schedule`/`child-leave`), `landing-015.test.tsx` (child-page landings unchanged; re-run), `registration-view.test.tsx` / `registration-view-team.test.tsx` (grep `child-season` only if they render the child page).
- **Phone journey, new** `e2e/flows/nav-018-01-child-switch-more.yaml` (`tags: [kids, navigation]`): Family → child A → switcher B (heading B) → More options → Activity → Back (More) → Back (B) → Back (Family list). Seed `e2e/runner/plans-018.ts`: 009's family (`plans-009.ts` line ~102: Priya with Leo and Sofia; reuse its seed helper, without the registration steps the flow doesn't need).
- **Flows to edit** (grep on `main`, plus 016's): `nav-04-tab-switch-keeps-stack.yaml` and `us2-09-coedit.yaml` (`child-activity-see-all` → `child-more` then `child-more-activity`); `us3-04-leave.yaml`, `us3-05-managing-leave.yaml` (`child-leave` → after `child-more`); `sched-011-us5-guardian.yaml` (`next-box-${LEO_REG}`, `next-event`, `next-open` → `child-next-card` / `child-next-then`; `next-see-schedule` kept); `reg-009-us1-open-register.yaml`, `reg-009-us3-withdraw-close.yaml` (heading text "Teams & seasons" if asserted by text; ids kept); `a11y-01-tour.yaml` (child page stop: assert `child-next-card` or `child-next-empty`, visit More options). Unchanged ids, re-run only: `edge-limit`, `us2-10-non-managing`, `us3-03-handoff`, `_lib/create-invite.yaml`, `home-016-01-needs-you-sign-up` (`child-registered-banner`).
- `--flows` before commit (check `uptime` first): `nav-018-01,nav-04-tab-switch-keeps-stack,us2-09-coedit,us3-04-leave,us3-05-managing-leave,sched-011-us5-guardian,reg-009-us3-withdraw-close` (7 flows).

## Cross-slice file overlaps

- `apps/mobile/src/features/chat/lostAccess.ts` (`RoomContext`): 018 adds `"family"`, 020 adds `"manage"`; 019 edits `RoomScreen.tsx` but not this file. Sequential, append-only.
- `e2e/selection/areas.ts`: 018 adds the `kids/chat` rule; 020 adds `admin/teams/*/chat.tsx` and `features/manage/**`. Different lines in the 015 block.
- `apps/mobile/test/schedules-support.ts`: 018 uses `childSchedules` fixtures; append only.
- `e2e/runner/plans.ts`, `e2e/flows/TESTIDS.md`, `docs/release-blockers.md`: one line each.
- `apps/mobile/src/features/home/wording.ts`: 018 imports `HOME.nextUp`, `arriveLine` read-only.

## Risks

- **016 not merged** when 018 starts: FR-007 rows can't be built. 018 branches from 017 → 016, so the read is there; if 016 was dropped, skip T014 and move FR-007 to Out of scope with the date.
- **Flow churn**: seven flows reach moved parts; each edit is listed above, and all seven run with `--flows` before commit.
- **`setParams` and `useChild`**: the page must read `childId` reactively and reset the scroll; the stack-sim case and a component test pin it.

## Complexity Tracking

None.
