# 039 — Sign-ups tab: the new look and the Place sheet (7f-2)

**Lane:** quick

## What and why

The Sign-ups tab gets the H-3 look, so an admin sees at a glance who still needs a division or a team. "Place" puts a child on a team from a sheet over the list (H-4), instead of a trip through the child's page.

Mockups: https://claude.ai/artifact/GfcbuxzC67LfDnhDuCBPyS (owner chose rows B, and the sheet that asks for the division first).

## Done when

- A1. The page shows "Sign-ups", whether sign-ups are open or closed and the date, and three filters with counts: All, No division, No team. No team still includes children with no division, so it matches the tab's count.
- A2. "Needs a division" comes first, then every division in season order with its grades or ages, weight limit and count. Empty ones say so. Children with no team come first in each, then newest first; five show, then "Show all N".
- A3. A row shows the child's name, grade, "Outside range" where it applies, and the team or a "No team yet" / "No division yet" warning. Tapping it opens the child's page, and Back returns to the same place in the list.
- A4. "Place" shows on children with no team, only to those who may place them, and never in an archived season.
- A5. The sheet lists the division's teams with player counts and coaches, and names every guardian who will be told. Saving puts the child on the team, closes the sheet and updates the list and counts.
- A6. For a child with no division, the sheet asks for that first (the recommended one marked), then the team. "Move to another division" opens the same step. Each step saves on its own; closing after the first leaves the child in the division with no team.
- A7. If someone else changed the child first, the sheet says so and shows what is saved now. A division with no teams says so. Loading, failed and offline states work in the list and the sheet.
- A8. Search, the No team link from Season, the tab count, and the page following the season button work as today.

## Out of scope

- The child's page, the division page's own Assign sheet, and Season's "Place" button (it still opens the child's page).
- New looks for Teams, People, Who has paid and team pages.

## What changes

- **Data, API, permissions:** none.
- **Screens:** the sign-ups list, also when opened from the season page; the new Place sheet. Guardian names and sign-up dates leave the rows; they stay on the child's page, and search still finds families.

## Where this differs from H-3 and H-4

7f-1's header stays; team names are shown in full; empty divisions stay; rows add the grade.

## Not checked on a phone

Phone runs are still off. Flows touched so far: `manage-020-01-admin-todo`, `reg-009-us2-place-move`, `reg-009-us3-withdraw-close`, `roster-010-us2-no-team-assign`.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Roadmap: 7f-1 merged, 7f-2 in progress, simulators note
- [x] List: header, three filters, groups, rows, order
- [x] Place sheet: team step, division step, conflicts, focus and announcements
- [x] Tests: filters and order, who sees Place, both steps, partial save, conflict, no teams, search and links as today
- [x] Flow list confirmed with `--e2e-plan`; release blocker row
- [x] Quick check (pgTAP skipped: stack not running), review: four findings, all fixed (an empty sheet for an adult who may not set teams; a save that outlived its closed sheet; no Try again when the season or club read failed; the first tap on a filter only hid the keyboard)

- Tests changed because they pinned the old look: `registrations-list`, `registrations-list-teams` (texts and headings loosened to behaviour), `roster-stack` (one total line), `admin-sign-ups-search` (the filters now stay above the results). New: `place-sheet`. The roster fake now answers "place in a division".
- Shared parts changed and who else uses them: `RadioOption` (optional `warning`; sign-up, team card, staff forms), `Icon` (optional `small`), `SearchField` (only this tab), `windowLine` (moved from the Season screen, which still uses it), theme contrast pairs (checks only, no new colour).

### Changed after approval

- A team or division is picked for the admin only when there is exactly one that fits; the mockup showed the first team picked.
- The filters stay visible while searching; tapping one ends the search.

### Deferred
