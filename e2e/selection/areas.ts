/**
 * The area map (spec 003, C2/D5): which phone-test areas a changed file touches.
 *
 * First matching rule wins, and there is no catch-all: a path nobody claimed is reported by `cli.ts check`
 * (a new file, and above all a new migration, is unmapped until its feature adds a line here; the author
 * decides whether it is that feature's area or `shared`). Order matters, so the groups below run from the
 * most specific to the most general:
 *   1. none           files that can't change what the phone does
 *   2. plans          e2e/runner/plans*.ts (selected by the flow keys in a changed hunk)
 *   3. shared         code every screen leans on: any change runs every flow on iPhone 15
 *   4. navigation     the per-tab `_layout.tsx` files
 *   5. 004-012 areas  nested paths first (they sit inside the admin and kids route trees)
 *   6. 001-002 areas  admin, notices, guardians, guardian-invites, kids, auth
 * Flow files (`e2e/flows/**`) are `none` here: `select.ts` selects a changed flow, and the flows that
 * `runFlow` a changed `_lib` file, by name, so they need no area.
 */
import { matchGlob } from "./glob.ts";

export const AREAS = [
  "auth",
  "kids",
  "guardian-invites",
  "guardians",
  "admin",
  "notices",
  "navigation",
  "a11y",
  "seasons",
  "teams",
  "staff",
  "coach",
  "league",
  "registration",
  "rosters",
  "schedules",
  "chat",
  "home",
  "fees",
] as const;
export type Area = (typeof AREAS)[number];
export type Target = { areas: Area[] } | "shared" | "none" | "plans";
export interface Rule {
  glob: string;
  to: Target;
  why?: string;
}

/** The three journeys that run with every selected change (plan D6): flow base names. */
export const CORE: string[] = [
  "us1-01-signin-code",
  "us2-03-accept-confirm",
  "admin-us2-02-accept-confirm",
];

/** The API integration files that run with every selected integration choice (spec 003b D3, FR-009): base names. */
export const INTEG_CORE: string[] = [
  "org-isolation",
  "league-isolation",
  "coach-isolation",
  "access-after-removal",
  "role-as-data",
];

const area = (...areas: Area[]): Target => ({ areas });
const M = "apps/mobile/src";
const T = `${M}/app/(tabs)`;
const ADMIN = `${T}/admin`;
const API = "apps/api/src";
const Q = `${API}/db/queries`;
const MIG = "supabase/migrations";
/** One rule per glob; a list shares the target and the reason. */
const rules = (to: Target, why: string, ...globs: string[]): Rule[] =>
  globs.map((glob) => ({ glob, to, why }));

export const RULES: Rule[] = [
  // ---- 1. none: docs, tests, tooling, and flow files (select.ts handles those by name) ----
  ...rules(
    "none",
    "documentation, specs and agent tooling",
    "docs/**",
    "specs/**",
    ".leanflow/**",
    ".claude/**",
    ".cursor/**",
    "**/*.md",
  ),
  ...rules(
    "none",
    "unit, integration and database tests, and the lint plugin (they can't change the phone)",
    "apps/*/test/**",
    "packages/*/test/**",
    "supabase/tests/**",
    "packages/eslint-plugin-local/**",
  ),
  ...rules(
    "none",
    "verify's own checks and tooling, and the git hooks that run them",
    "scripts/checks/**",
    "scripts/check-budgets.sh",
    "scripts/db",
    ".githooks/**",
    "scripts/lib/**",
    "scripts/tests/**",
    "e2e/selection/**",
    "e2e/test/**",
    "e2e/two-device/**", // run by hand with --two-device, never by verify
  ),
  ...rules(
    "none",
    "flow files and _lib sub-flows/scripts: select.ts selects a changed flow, and the flows that runFlow a changed _lib file or script, by name. Any other file under e2e/flows stays unmapped (TESTIDS.md is md, above)",
    "e2e/flows/*.yaml",
    "e2e/flows/_lib/*.{yaml,js}",
  ),
  ...rules(
    "none",
    "staging deploy files (docs/staging.md): the API image, its Render Blueprint, the hosted-database scripts, the EAS profiles. They change no screen and no flow",
    "Dockerfile",
    ".dockerignore",
    "render.yaml",
    "deploy/**",
    "scripts/staging/**",
    "apps/mobile/eas.json",
  ),
  ...rules(
    "none",
    "lint, format, ignore and env-example files",
    "biome.json",
    ".gitignore",
    "supabase/.gitignore",
    ".github/**",
    "apps/mobile/{eslint.config.mjs,jest.config.js}",
    "apps/*/vitest.config.*",
    "apps/*/.env.example",
    "apps/mobile/expo-env.d.ts",
  ),

  // ---- 2. plans ----
  ...rules(
    "plans",
    "a hunk's quoted flow keys pick the flows; a hunk with none counts as shared",
    "e2e/runner/plans*.ts",
  ),

  // ---- 3. shared: every iPhone 15 flow runs ----
  ...rules(
    "shared",
    "repo and e2e runner",
    "e2e/runner/**",
    "e2e/package.json",
    "e2e/tsconfig.json",
    "e2e/payloads/**",
    "scripts/verify",
    "pnpm-lock.yaml",
    "package.json",
    "pnpm-workspace.yaml",
    "turbo.json",
    "tsconfig.base.json",
    ".nvmrc",
  ),
  ...rules(
    "shared",
    "mobile app shell, UI kit, API client and session",
    "apps/mobile/{app.config.ts,metro*.js,package.json,tsconfig.json,babel.config.js}",
    "apps/mobile/assets/**",
    `${M}/app/{_layout,index,+native-intent}.tsx`,
    `${T}/_layout.tsx`,
    `${M}/{ui,api,a11y,forms,e2e}/**`,
    `${M}/features/common/**`,
    `${M}/auth/{session.tsx,supabase.ts,secure-storage.ts}`,
    `${M}/lock/{LockGate,PrivacyCover}.tsx`,
    `${M}/config.ts`,
  ),
  ...rules(
    "shared",
    "theme, base contracts and domain, package manifests",
    "packages/theme/**",
    "packages/contracts/src/{index,errors,links}.ts",
    "packages/contracts/src/api/{index,common}.ts",
    "packages/*/package.json",
    "packages/*/tsconfig.json",
    "packages/domain/src/index.ts",
    "packages/domain/src/activityParts.ts",
  ),
  ...rules(
    "shared",
    "API app wiring, middleware, auth, db plumbing, and the helpers every staff-facing route uses",
    `${API}/{app,index,config,context,deps}.ts`,
    `${API}/{middleware,auth}/**`,
    `${API}/db/*.ts`,
    `${Q}/cursor.ts`,
    `${Q}/{authz,invite-rows}.ts`,
    `${API}/routes/withConflict.ts`,
    "apps/api/{package.json,build.mjs,tsconfig.json}",
  ),
  ...rules(
    "shared",
    "database config and seeds; migrations 01, 02, 06-10 (10 is the core commands, used across areas), 13, 14, 18-20 (base schema, audit, authz, RLS, invariants) and 38, 39, 41, 46, 54 (roles, permissions and authz used by every staff-facing area), 81 (a trigger on the sign-in service's user table: every sign-in passes it) and 82 (every permission gate, with the second sign-in step removed)",
    "supabase/{config.jsonc,seed.sql,seed-roles.sql}",
    `${MIG}/*_{01,02,06,07,08,09,10,13,14,18,19,20}_*.sql`,
    `${MIG}/*_{38,39,41,46,54,81,82}_*.sql`,
  ),

  // ---- 4. navigation: the per-tab layouts (before the 004-012 and 001-002 area rules) ----
  ...rules(
    area("navigation"),
    "stack layouts of each tab",
    `${T}/*/_layout.tsx`,
    `${T}/home/{activity,account}/_layout.tsx`,
    `${M}/features/notices/{origin.ts,useOriginBack.tsx}`,
  ),

  // ---- 5. 004-012 areas. Nested paths first: they live inside the admin, kids and activity trees ----
  // Pages that moved or were added by 015 (ADR 0021). They sit under the `admin` and `home` trees, so they come first
  // (the `${ADMIN}/**/teams/*` rules below would otherwise claim the coach pages, and `home/**` the notices and chat ones).
  ...rules(
    area("schedules"),
    "coach schedule pages under the Teams tab, and the guardian event routes opened from Home or Schedule",
    `${T}/teams/*/{schedule,add-practice}.tsx`,
    `${T}/teams/*/events/**`,
    `${T}/{home,schedule}/kids/**`,
  ),
  ...rules(
    area("chat"),
    "a coach's team chat room, opened from My teams (020); before the coach rule below, which claims the rest of the tab",
    `${T}/teams/*/chat.tsx`,
  ),
  ...rules(area("coach"), "the coach's team pages (the Teams tab)", `${T}/teams/**`),
  ...rules(
    area("chat"),
    "chat pages opened from Home, and from a child page's Team chat (018)",
    `${T}/home/activity/chat-{room,report}/**`,
    `${T}/home/chat/**`,
    `${T}/kids/chat/**`,
  ),
  ...rules(
    area("notices"),
    "Activity and Account pages opened from Home",
    `${T}/home/{activity,account}/**`,
  ),
  // home (015): the Home and Schedule tabs.
  ...rules(
    area("home"),
    "Home and Schedule tabs, and the family reads (events, needs you)",
    `${T}/home/**`,
    `${T}/schedule/**`,
    `${M}/features/home/**`,
    `${API}/routes/family.ts`,
    `${Q}/family.ts`,
    "packages/contracts/src/api/family.ts",
    `${MIG}/*_{74,75}_*.sql`,
  ),
  // fees (013)
  ...rules(
    area("fees"),
    "registration fees and payments",
    `${T}/kids/*/pay.tsx`,
    `${ADMIN}/*/seasons/*/payments/**`,
    `${M}/features/fees/**`,
    `${API}/routes/{fees,stripe}.ts`,
    `${API}/payments/**`,
    `${Q}/fees.ts`,
    "packages/contracts/src/api/fees.ts",
    "packages/domain/src/fees.ts",
    `${MIG}/*_{76,77,78}_*.sql`,
  ),
  // schedules (011)
  ...rules(
    area("schedules"),
    "schedule screens nested in the admin, coach, kids routes",
    `${ADMIN}/*/seasons/*/schedule.tsx`,
    `${ADMIN}/**/teams/*/{schedule,add-event}.tsx`,
    `${ADMIN}/**/teams/*/events/**`,
    `${T}/kids/*/teams/**`,
    `${M}/features/schedules/**`,
    `${API}/routes/{schedules,team-schedule,child-schedule}.ts`,
    `${Q}/schedules.ts`,
    "packages/contracts/src/api/schedules.ts",
    "packages/domain/src/schedule.ts",
    `${MIG}/*_{67,68,69}_*.sql`,
  ),
  // posts about an event (031): chat posts carry an event of the team's schedule, and deleting the event drops the tag
  ...rules(
    area("chat", "schedules"),
    "a chat post about an event: migration 84 adds the column, the foreign key on the schedule's events and the chat reads; 85 (036) moves those posts when the event changes",
    `${MIG}/*_{84,85}_*.sql`,
  ),
  // chat (012)
  ...rules(
    area("chat"),
    "team chat",
    `${T}/chat/**`,
    `${ADMIN}/**/teams/*/chat.tsx`,
    `${M}/features/chat/**`,
    `${API}/routes/{chat,chat-live,chat-reports}.ts`,
    `${API}/live/**`,
    `${Q}/{chat,chat-cursor}.ts`,
    "packages/contracts/src/api/chat.ts",
    "packages/domain/src/chat.ts",
    `${MIG}/*_{70,71,72,73}_*.sql`,
  ),
  // rosters (010)
  ...rules(
    area("rosters"),
    "team rosters",
    `${ADMIN}/**/teams/*/add-players.tsx`,
    `${M}/features/rosters/**`,
    `${API}/routes/rosters.ts`,
    `${Q}/{rosters,rosterCounts}.ts`,
    "packages/contracts/src/api/rosters.ts",
    `${MIG}/*_{64,65,66}_*.sql`,
  ),
  // find a club (046). Before the registration, admin, league and kids rules, which would claim some of these.
  ...rules(
    area("registration", "admin", "league"),
    "finding a club: the parents' search and pages, and the admins' Who can find us",
    `${T}/kids/find.tsx`,
    `${T}/kids/{clubs,leagues}/**`,
    `${ADMIN}/*/listing.tsx`,
    `${ADMIN}/league/*/listing.tsx`,
    `${M}/features/clubs/**`,
    `${API}/routes/clubs.ts`,
    `${Q}/{clubs,listingActivity}.ts`,
    "packages/contracts/src/api/clubs.ts",
    `${MIG}/*_{86,87}_*.sql`,
  ),
  // registration (009)
  ...rules(
    area("registration"),
    "season registration",
    `${ADMIN}/*/seasons/*/registration{.tsx,s/**}`,
    `${ADMIN}/*/seasons/*/questions.tsx`,
    `${T}/kids/*/details.tsx`,
    `${T}/kids/sign-up/**`,
    `${M}/features/registration/**`,
    `${API}/routes/{registrations,details}.ts`,
    `${Q}/{registrations,details}.ts`,
    "packages/contracts/src/api/{registrations,details,questions}.ts",
    "packages/domain/src/{registration,details}.ts",
    `${MIG}/*_{61,62,63,88,89,90}_*.sql`,
  ),
  // staff (006 staff and roles, 007 office)
  ...rules(
    area("staff"),
    "staff, roles and office",
    `${ADMIN}/**/teams/*/add-staff.tsx`,
    `${ADMIN}/*/staff/**`,
    `${M}/features/staff/**`,
    `${API}/routes/staff.ts`,
    `${Q}/staff.ts`,
    "packages/contracts/src/api/staff.ts",
    "packages/domain/src/staff.ts",
    `${MIG}/*_{36,37,40,42,43,44,45,47,48,49,50,51,52,53}_*.sql`,
  ),
  // teams (005)
  ...rules(
    area("teams"),
    "teams (the rest of the team screens under a division)",
    `${ADMIN}/*/seasons/*/divisions/*/teams/**`,
    `${M}/features/teams/**`,
    `${API}/routes/teams.ts`,
    `${Q}/teams.ts`,
    "packages/domain/src/team.ts",
    `${MIG}/*_{30,31,32,33,34,35}_*.sql`,
  ),
  // seasons (004)
  ...rules(
    area("seasons"),
    "seasons and divisions (the rest of the season tree)",
    `${ADMIN}/*/seasons/**`,
    `${M}/features/seasons/**`,
    `${API}/routes/seasons.ts`,
    `${Q}/seasons.ts`,
    "packages/contracts/src/api/seasons.ts",
    "packages/domain/src/season.ts",
    `${MIG}/*_{24,25,26,27,28,29}_*.sql`,
  ),
  // admin mode (038): its bar, season choice, Season screen and first pages. They show seasons, registrations, staff and fees.
  ...rules(
    area("admin", "seasons", "registration", "staff"),
    "admin mode (038): the bar, the season choice, the Season screen and the tabs' first pages",
    `${M}/features/adminMode/**`,
  ),
  // manage (020): the search and links shared by admin mode and My teams
  ...rules(
    area("coach", "admin"),
    "search and links shared by admin mode and My teams (020, 038)",
    `${M}/features/manage/**`,
  ),
  // coach: the emergency page (048)
  ...rules(
    area("coach"),
    "the coach's emergency page: the copy on the phone, openings, and its API (048)",
    "apps/mobile/src/app/emergency/**",
    "apps/mobile/src/emergency/**",
    "apps/mobile/src/features/emergency/**",
    `${API}/routes/emergency.ts`,
    `${Q}/emergency.ts`,
    "packages/contracts/src/api/emergency.ts",
    `${MIG}/*_{91,92}_*.sql`,
  ),
  // registration: signed waivers (049)
  ...rules(
    area("registration", "seasons"),
    "a season's waivers, the parent's sign step, signed records and their API (049)",
    `${M}/features/waivers/**`,
    `${T}/kids/*/waivers.tsx`,
    `${T}/admin/*/seasons/*/waivers/**`,
    `${API}/routes/waivers.ts`,
    `${Q}/waivers.ts`,
    "packages/contracts/src/api/waivers.ts",
    "packages/domain/src/waivers.ts",
    `${MIG}/*_{93,94}_*.sql`,
  ),
  // places and the waitlist (050)
  ...rules(
    area("registration", "seasons"),
    "a division's places, the waitlist, offers, and their API (050)",
    `${ADMIN}/*/seasons/*/waitlist.tsx`,
    `${M}/features/waitlist/**`,
    `${API}/routes/waitlist.ts`,
    `${Q}/waitlist.ts`,
    "packages/contracts/src/api/waitlist.ts",
    "packages/domain/src/waitlist.ts",
    `${MIG}/*_{95,96,97}_*.sql`,
  ),
  // coach (the coach's teams tab)
  ...rules(
    area("coach"),
    "coach tab (the rest of the teams tab; its layout is navigation)",
    `${M}/features/coach/**`,
    `${API}/routes/coach.ts`,
    `${Q}/coach.ts`,
  ),
  // league (008 standalone orgs, 008b league admin). LeaguePage sits in features/admin, so it must precede `admin`.
  ...rules(
    area("league"),
    "league admin and standalone organisations",
    `${ADMIN}/league/**`,
    `${M}/features/admin/{LeaguePage,useLeagueQueries}.*`,
    `${M}/features/start/**`,
    `${API}/routes/leagues.ts`,
    `${Q}/leagues.ts`,
    "packages/contracts/src/api/leagues.ts",
    "packages/domain/src/leagueActivity.ts",
    "packages/contracts/src/api/approval.ts",
    `${Q}/approval.ts`,
    `${MIG}/*_{56,57,58,59,60}_*.sql`,
    `${MIG}/*_{98,99,100}_*.sql`, // 051: starting a league or club, and our check of it
  ),

  // invites accepted at once (025)
  ...rules(
    area("guardian-invites", "admin", "staff", "notices", "home"),
    "invite accepting without approval (025)",
    `${MIG}/*_{79,80}_*.sql`,
  ),

  // ---- 6. 001-002 areas ----
  // guardian-invites and guardians: their screens sit in the kids tree, so they come before kids
  ...rules(
    area("guardian-invites"),
    "inviting and accepting guardians",
    `${T}/kids/*/invite.tsx`,
    `${M}/app/invite/**`,
    `${M}/features/invites/**`,
    `${API}/routes/invites.ts`,
    `${Q}/invites.ts`,
    "packages/contracts/src/api/invites.ts",
    `${MIG}/*_{04,11}_*.sql`,
  ),
  ...rules(
    area("guardians"),
    "remove, hand off, leave",
    `${T}/kids/*/{hand-off,remove}.tsx`,
    `${M}/features/guardians/**`,
    `${API}/routes/guardians.ts`,
    `${Q}/guardians.ts`,
    "packages/contracts/src/api/guardians.ts",
    `${MIG}/*_12_*.sql`,
  ),
  ...rules(
    area("admin"),
    "organisation admin",
    `${ADMIN}/**`,
    `${M}/app/admin-invite/**`,
    `${M}/features/admin/**`,
    `${API}/routes/{admin,admin-invites}.ts`,
    `${Q}/admin.ts`,
    `${API}/{admin,operator}/**`,
    "packages/contracts/src/api/{admin,mfa-history}.ts",
    "packages/domain/src/orgActivity.ts",
    `${MIG}/*_{15,16,21,22,23,55}_*.sql`, // 16, 22, 55: the second sign-in step, removed in 026
  ),
  ...rules(
    area("notices"),
    "activity tab, account tab, notices and push",
    `${M}/features/notices/**`,
    `${M}/push/**`,
    `${API}/push/**`,
    `${API}/routes/{notices,activity,push-registrations}.ts`,
    `${Q}/{notices,activity}.ts`,
    "packages/contracts/src/{push.ts,api/notices.ts,api/push-registrations.ts}",
    "packages/domain/src/activity.ts",
    `${MIG}/*_{05,17,83}_*.sql`,
  ),
  ...rules(
    area("kids"),
    "children",
    `${T}/kids/**`,
    `${M}/features/children/**`,
    `${API}/routes/children.ts`,
    `${Q}/children.ts`,
    "packages/contracts/src/api/children.ts",
    "packages/domain/src/{dob,relationship}.ts",
    `${MIG}/*_03_*.sql`,
  ),
  ...rules(
    area("auth"),
    "sign-in, onboarding, lock screen, links, templates",
    `${M}/app/{(auth),(onboarding),auth}/**`,
    `${M}/auth/**`,
    `${M}/onboarding/**`,
    `${M}/lock/**`,
    `${API}/routes/{me,links,health}.ts`,
    `${Q}/me.ts`,
    `${API}/links/**`,
    "packages/contracts/src/api/{account,health}.ts",
    `${MIG}/*_101_*.sql`, // 058: acceptance of the terms
    "packages/domain/src/phone.ts",
    "supabase/templates/**",
  ),
];

/** The target of the first rule matching `path`, or undefined when nobody claimed it. */
export function classify(path: string): Target | undefined {
  for (const r of RULES) if (matchGlob(r.glob, path)) return r.to;
  return undefined;
}
