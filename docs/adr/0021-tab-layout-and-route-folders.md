# 0021. Five icon tabs; route folders keep their names, gates are per page

- Status: Accepted
- Date: 2026-12-10
- Feature: specs/015-home-tabs

## Context
The UI redo replaces six text tabs (Kids, Teams, Chat, Activity, Account, Admin) with five icon tabs: Home, Schedule, Chat, Family, Manage. Family is today's Kids. Manage is today's Admin plus a coach's Teams. Account and Activity open over Home. About 45 source files build `/(tabs)/admin/…` paths and about 20 build `/(tabs)/kids/…` paths. The Admin stack is wrapped whole by the two-step check, but a coach must reach their teams in Manage without it.

## Decision
- A route folder keeps its name when its tab is renamed: `kids` is the Family tab, `admin` is the Manage tab. A tab's title, icon and test id are separate from its folder.
- Pages without a tab of their own move under the tab they open from: `teams/**` → `admin/teams/**`, `activity/**` → `home/activity/**`, `account/**` → `home/account/**`.
- A stack whose pages need different gates picks the gate per page through the navigator's `screenLayout` (Manage: TeamsGate for My teams and coach pages, AdminGate for admin pages). A gate never replaces a whole stack whose root some users may see ungated.
- A screen reachable from more than one tab gets a thin route file in each stack, and its "go to root" exits name the root of the stack it was opened in (the guardian `Scope.stack`).

## Alternatives considered
- Rename the folders to `family` and `manage`: about 65 files and every notice target change for a word users don't see.
- Keep Activity and Account as hidden tabs: no tab is marked as selected while they show, and their roots have no Back.
- Keep AdminGate around the whole Manage stack: coaches who are admins would face the check to see their teams (spec 015 FR-010).

## Consequences
- Paths and tab names differ (`/(tabs)/admin` is "Manage"). Comments and the e2e TESTIDS list say so.
- New screens shared between tabs need a route file per stack. The phone-test area map gets a line for each.
