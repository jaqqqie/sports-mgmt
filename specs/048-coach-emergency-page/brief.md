# 048 — The coach's emergency page (registration slice 10b-2)

**Lane:** full: coaches start to read children's health notes, and those notes are kept on their phones.

## What and why

At the field, a coach opens a player and sees health notes and who to call, with or without signal. Families signing up are already told that coaches see this (sharing wording 3); until it ships, a parent may believe a coach knows about an allergy (release blocker 50).

## Done when

- A1. From a team, "Emergency details" lists its players; a player opens mockup C1: health note, then guardians and emergency contacts, each with a Call button.
- A2. It works with no signal, also when the app is opened cold hours after it was last used. The page says when the details were last updated.
- A3. A coach sees only players now on a team they now coach, and only what that family agreed to share. Birth date, address, school, doctor, insurance and emails never reach the phone.
- A4. "Nothing to tell", "Not given" and "This family hasn't shared emergency details. Ask the club." look different, so a gap never reads as "no allergies".
- A5. Every opening is recorded, offline ones too, once each, with the time it happened. The family and the club's admins see it in Activity.
- A6. The notes are protected and cleared as in the table below.

## How health notes on a coach's phone are protected, and when they are cleared

| | |
|---|---|
| **Kept** | Names, grade, age, health notes, contacts, guardians' names and phones, for the coach's current teams only |
| **Encrypted** | One AES-256 file. Its key is in the phone's keychain, never moved to another phone or a backup; on iPhone, readable only while the phone is unlocked |
| **No screen lock on the phone** | Nothing is kept: the page works with signal only, and says why |
| **On screen** | Behind the app's own lock when the coach uses it. On iPhone, always blanked in the app switcher. Never in the ordinary cache, logs or error reports |
| **Cleared at once** | Sign-out, "sign out everywhere" or an ended session; a fresh install; the screen lock turned off |
| **Cleared when the app is next opened, returned to, or the page opened, with signal** (at most a minute after the last update) | The coach left the team, the child left it, the team was archived, the family withdrew |
| **Cleared without signal** | After the season's last day; 7 days after the last update, when the page says to connect |

**Limits:** clearing needs the app to run. A phone that is lost, or never opened again, keeps the encrypted file; a phone kept offline shows a removed player for up to 7 days. A coach can always take a screenshot or remember.

## Out of scope

- Sizes, photos, a printed sheet, telling coaches when a note changes, and any access for team parents.

## Questions, answered

Approved by the owner with all three recommendations (2026-12-22).

1. **When a coach's access ends.** I recommend the season's last day; admins keep theirs 30 days longer. Playoffs after that date need the admin to move it.
2. **7 days without signal.** Shorter is safer if a phone is lost; longer suits a camp. I recommend 7.
3. **A phone with no screen lock keeps nothing.** I recommend yes, although that coach has no page without signal.

## Plan

**Approach.** The app downloads all the coach's emergency details at once: at launch, on return to the app (at most once a minute) and when the page opens. The page always reads the saved copy, so offline and online are one path. Each successful answer replaces the whole copy, which is what clears players and teams that are gone; an error clears nothing. Not built: per-player downloads, remote wipe.

**Measured for this plan**
- *Offline sign-in (the app's auth library, run here):* with no connection and a sign-in token over an hour old, it waits 25 s and reports "signed out", though the sign-in is still stored. Today the app would then show the sign-in page. So this slice must change app start-up, below.
- *Storage:* a throwaway app on an Android emulator, three runs. Three full teams (75 players, each with a 1,000-letter note; 189 KB) saved as one encrypted file in 4–5 ms and read in 3 ms. The approved design's idea, the keychain itself, also held them, but in 172 pieces, 358–450 ms to save, and the app's helper deletes the old copy before writing the new one. So I chose the file, with only its key in the keychain.
- *Unmeasured:* anything on an iPhone. This machine has none, so the checks listed under "Tests" run on the Mac before release.

**Data** (migrations 91 enum labels, 92 the rest)
- Permission `own_team_emergency.read` (area `teams`), for the coach role, head and assistant.
- `app.emergency_copy(adult_id, registration_id, first_sent_at, last_sent_at, pk (adult_id, registration_id))`: whose notes were sent to which coach.
- `app.emergency_opening(id uuid pk, adult_id, registration_id, opened_at, received_at)`: `id` comes from the phone, so a repeat changes nothing.
- Both: RLS on, no reader, in the persona matrix.
- `app.take_emergency_details() returns jsonb`: teams from `authz.my_team_ids_with('own_team_emergency.read')`, active sign-ups on them, org today ≤ season end. Contacts and health only if in `app.shared_now`; guardians only if the sign-up shared details at all. Writes `emergency_copy`; audits `registration.emergency_sent` the first time per coach and sign-up.
- `app.record_emergency_openings(p_openings jsonb) returns uuid[]`: up to 200 of `{id, registrationId, openedAt}`. Accepted only for a sign-up in this coach's `emergency_copy`, even if they have left the team since; `openedAt` is held between `first_sent_at` and now. At most 50 a day per coach and sign-up, and none from more than 8 days after the last sending. Audits `registration.emergency_opened` with team and time, never content. Returns every id it has dealt with, refused ones too, so the phone stops sending them.

**API** (`packages/contracts/src/api/emergency.ts`; limit `EMERGENCY_RULES` 20 a minute, 300 a day)
- `POST /v1/emergency/details` → `{teams: [{teamId, teamName, orgName, lastDay, players: [{registrationId, firstName, lastName, grade, age, shared, health: {nothing, note} | null, contacts: [{name, relationship, phone}], guardians: [{name, phone}]}]}]}`
- `POST /v1/emergency/openings {openings}` → `{done: [id]}`

**Phone**
- `src/emergency/store.ts`: file `emergency.bin`, written to a temporary file and then moved, so a crash never loses the last good copy; key `emergencyKey` in the keychain. Clearing deletes the key first. An answer that arrives after sign-out is dropped, not saved.
- `src/emergency/openings.ts`: an opening is saved before the notes show, in a file of ids and times only. Unsent ones survive sign-out and go when that coach next signs in.
- Routes `/emergency` and `/emergency/[registrationId]`, outside the tabs.
- **Start-up:** the session gains a state `offline`: a stored sign-in that couldn't be renewed for lack of connection. It is reached after 3 s and shows "You're offline", with "Emergency details" for a coach with a saved copy. The app's lock must read the adult from the stored sign-in; today it would find nobody and stay open.
- **Weak signal:** a renewal that fails for lack of connection no longer counts as an ended session. Today it can sign the coach out, which would clear the notes.

**Rules kept**
- **I, II:** no policy on a child table changes; coaches read through one function that returns only the fields above. The need is named here: an emergency at the field.
- **IV:** every opening is audited, and so is the first sending, because only an honest app reports openings.
- **V:** a hidden address or school is never in the answer. A guardian who coaches the child's team sees the other guardians' phones, as any coach does: a court order hides only what it names.
- **VII:** the wording families agreed to already says this; earlier sign-ups share nothing.
- **IX:** no new service or dependency (`expo-crypto` is already in the app).
- **XI, offline work:** labels, 2× text; openings sync without loss or duplicates.

**Tests first**, by a separate agent
- *Database and API* (two clubs, two teams, a coach who left): A3, A5; other roles and other teams get nothing; earlier wording; the season's last day; repeated, late, forged and future-dated openings; no health text in audit rows or errors.
- *Phone:* every row of the table above; an answer after sign-out; a crash mid-save; a damaged file; the clock moved back; offline cold start with the app lock on; weak signal; A4.
- *On the Mac, before release:* the no-signal phone flow, keychain behaviour with the passcode removed, VoiceOver.

**Accepted:** after three failed Face ID tries the only way in is signing in by email, which needs signal and clears the notes. The list page and the offline page have no mockup.

**Keys needed from you:** none.

---

## Interfaces (the tests and the build both follow these exactly)

**SQL.** Both functions: `security definer`, `search_path = ''`, execute for `authenticated` only. No signed-in user SM001, no profile SM008. The two tables: no grant, no policy.
- `app.take_emergency_details()` returns `{"teams": [...]}` in the API's shape below; no team: `{"teams": []}`. Teams by org name, team name; players as `app.my_team_roster`. A team is left out once `app.org_today(org)` is after the season's `end_date`; `lastDay` is that date.
- A sign-up without a `registration_answers` row: `shared: false`, `health: null`, `contacts: []`, `guardians: []`, and no row in `emergency_copy`, no audit entry.
- `health` null with `shared: true` means not given. `contacts`: slot 1, then 2, only those in `app.shared_now` that have a value. `guardians`: active ones, in the order of `app.registration_guardians_for_org`.
- Audit `registration.emergency_sent`, `after {seasonName, orgName, childFirstName, childLastName, teamName}`, before null, once per (adult, sign-up) for ever.
- `app.record_emergency_openings(p_openings jsonb)`: not an array, more than 200, or an item without a uuid `id`, uuid `registrationId` and a timestamp `openedAt`: SM009 `openings`, nothing written. Otherwise every id comes back. An id already stored, by anyone, or a sign-up not in this adult's `emergency_copy`: nothing written.
- Audit `registration.emergency_opened`, `after` as above plus `openedAt` (as `app.iso_utc`), one per opening. `teamName` is the sign-up's team now, or null.
- Activity items gain `registration.openedAt` (ISO or null); both actions have a line in the child's and the club's activity.

**API.** As in the plan; `grade` and `age` as in `CoachRosterPlayer` (`age` is its `ageOnAsOf`); phones E.164. `POST /v1/emergency/details` takes no body. Contracts: `EmergencyDetails`, `EmergencyTeam`, `EmergencyPlayer`, `RecordOpeningsRequest`, `RecordOpeningsResponse`.

**Phone, `apps/mobile/src/emergency/`**
- `store.ts`: `saveEmergency(adultId, teams, now?) -> Promise<"saved" | "no_screen_lock">`; `readEmergency(adultId, now?) -> Promise<{status: "ready", savedAt: number, teams} | {status: "none"} | {status: "expired"}>`; `clearEmergency() -> Promise<void>`. Constants `EMERGENCY_MAX_AGE_MS` (7 days), `EMERGENCY_FILE = "emergency.bin"` in `Paths.document`; keychain key `SECURE_KEYS.emergencyKey`.
- `readEmergency` clears and answers `expired` when older than 7 days or saved more than a day in the future; clears and answers `none` for another adult's copy, a damaged file, a missing key, or `getEnrolledLevelAsync()` = `NONE`. Teams past `lastDay` (the phone's date) are dropped, and the copy with them when none is left.
- `refresh.ts`: `refreshEmergency(adultId, {force?: boolean}) -> Promise<{teams, kept: boolean} | null>`: null when skipped (under a minute old). Rejects on failure and changes nothing stored. No teams in the answer clears the copy. After a `clearEmergency()` during the request, it saves nothing.
- `openings.ts`: `recordOpening(adultId, registrationId, now?) -> Promise<void>` (never rejects: a failed save must not block the notes); `flushOpenings(adultId) -> Promise<void>`: sends at most 200 a call, removes only ids in `done`, keeps the rest on failure. File `openings-<adultId>.json`: `[{id, registrationId, openedAt}]`, nothing else.
- `SessionState` gains `{status: "offline"; session: null; adultId: string}`. `currentAdultId()` answers from the stored sign-in when it can't be renewed for lack of connection. `signOut`, `sessionExpired`, the 30-day limit and a fresh install clear the copy; `offline` never does.
- `request()` rejects with `NetworkError`, and never signs out, when the renewal failed for lack of connection.
- Test ids: `coach-team-emergency` (team page), `emergency-list`, `emergency-player-row`, `emergency-player`, `emergency-health-note` | `emergency-health-nothing` | `emergency-health-not-given` | `emergency-not-shared`, `emergency-call-<n>` from 0, `emergency-updated`, `emergency-expired`, `emergency-no-lock`, `emergency-cover`, `offline-screen`, `offline-emergency`, `offline-retry`.
- `/emergency?teamId=` shows one team; without it, all. Files `app/emergency/index.tsx` and `[registrationId].tsx`; the offline page renders from `app/index.tsx`.
- When things run, `sync.tsx` (`<EmergencySync />`, mounted once inside `LockGate`): signed in and active, at launch and on each return to the app: `refreshEmergency` for an adult whose `me.teams.count` is over 0, else `clearEmergency`; and `flushOpenings` for everyone. The page calls `refreshEmergency(force)` on opening, a step down does so too, and `flushOpenings` runs after each `recordOpening`. A failure is silent. Offline: none of these.
- With no screen lock the page shows the teams `refreshEmergency` returned, from memory only.
- API: a malformed list of openings is 422, as other SM009 refusals.

## Work log

- [x] Owner's yes on the brief, all three recommendations (2026-12-22)
- [x] Tests first (separate agent), each seen failing on the missing feature; kept out of the checks by the suffix `.tests-first`
- [x] Database: migrations 91-92, matrix, area map
- [x] API, contracts, activity wording
- [x] Phone: store, openings, session state `offline`, lock, weak signal
- [x] Phone: screens and the way in from a team
- [x] Demo data; pinned lists and heavy callers searched (permissions, rate limits)
- [x] `/code-review` and security review, one fix round
- [x] Full check without phone flows (2026-12-23; not a full pass: no simulator here); release blockers, roadmap

### Changed after approval

- The way in is also on My teams when its list can't load, or a coach with no signal could not reach the page.
- From the reviews: the copy is cleared before a sign-out waits for the network, and the app lock stays up until it is over; a return to the app refreshes after a minute, not 15; openings are capped (50 a day per coach and player); an answer the phone can't save still shows while the page is open; "readable only while unlocked" is true of iPhone only.
- "Sign out everywhere" clears the copy once it worked, as a failed one leaves the coach signed in.
- The coach role's description names the emergency details.

### Deferred
