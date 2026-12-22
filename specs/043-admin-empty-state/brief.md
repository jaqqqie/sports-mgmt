# 043 — Admin mode says so when there is no organization to show

**Lane:** quick

## What and why

On TestFlight (2026-12-22) the owner opened admin mode and got an empty page: only "Admin ✕" and a Season tab. The app knew he was an admin (Home showed the Admin button) but the list of his organizations came back empty, and the Season page draws nothing in that state. The likely cause on staging is a database behind the app; whatever the cause, an empty page tells the person nothing and gives them nothing to do.

## Done when

- A1. When admin mode has finished loading, nothing failed, and there is no organization to show, the Season page shows a short message and a "Try again" button instead of nothing.
- A2. "Try again" reads the person's roles and organizations again; when an organization comes back, the page shows it as usual.
- A3. The other states are unchanged: loading shows the placeholder, a failed read shows the error with Retry, an organization with no season shows "No season yet".
- A4. `scripts/verify --quick` passes.

## Out of scope

- Why the list was empty on staging (the hosted database needs its pending migrations; owner step).
- Hiding Home's Admin button in this state: the count that shows it comes from the server.
- A league-only admin: already goes straight to the league page.

## What changes

- **Screens:** `features/adminMode/SeasonScreen.tsx` gains one empty state (test id `admin-no-clubs`); two strings in `features/adminMode/wording.ts`.
- **Words (new, for the owner to approve):**
  - Title: "Nothing to manage yet"
  - Body: "We couldn't find an organization for you to manage. If you were just made an admin, try again in a moment."
  - Button: "Try again"
- **Tests:** one component test in `test/screens/admin-season.test.tsx`: an admin count above zero with an empty organization list shows the message; Try again with an organization now present shows its season.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Empty state and wording
- [x] Component test
- [x] `scripts/verify --quick` (pgTAP skipped: demo data in the local database; no database change here)
- [x] One review (one point raised and withdrawn: loading is already covered by `waiting`)

### Changed after approval

### Deferred
