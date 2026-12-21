/** FR-003/FR-004 (C2, re-check 2026-12-09): the area map. First matching rule wins; 004-012 nested paths come first. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { AREAS, CORE, classify, RULES } from "../../selection/areas.ts";

const A = (...areas: string[]) => ({ areas });
const M = "apps/mobile/src";
const ADMIN = `${M}/app/(tabs)/admin/[orgId]`;
const TEAM = `${ADMIN}/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]`;
const MIG = "supabase/migrations/20261205000";

const TABLE: [string, unknown][] = [
  // 004-012 ordering traps
  [`${TEAM}/chat.tsx`, A("chat")],
  [`${TEAM}/schedule.tsx`, A("schedules")],
  [`${TEAM}/add-event.tsx`, A("schedules")],
  [`${TEAM}/events/[eventId].tsx`, A("schedules")],
  [`${TEAM}/add-players.tsx`, A("rosters")],
  [`${TEAM}/add-staff.tsx`, A("staff")],
  [`${TEAM}/index.tsx`, A("teams")],
  [`${ADMIN}/seasons/[seasonId]/registrations/index.tsx`, A("registration")],
  [`${ADMIN}/seasons/[seasonId]/schedule.tsx`, A("schedules")],
  [`${ADMIN}/seasons/new.tsx`, A("seasons")],
  [`${ADMIN}/seasons/[seasonId]/divisions/[divisionId]/index.tsx`, A("seasons")],
  [`${ADMIN}/staff/index.tsx`, A("staff")],
  [`${M}/app/(tabs)/admin/league/index.tsx`, A("league")],
  [`${M}/features/admin/LeaguePage.tsx`, A("league")],
  [`${M}/features/admin/OrgPage.tsx`, A("admin")],
  [`${M}/features/admin/AdminGate.tsx`, A("admin")],
  [`${M}/app/(tabs)/kids/[childId]/teams/[teamId]/schedule.tsx`, A("schedules")],
  [`${M}/app/(tabs)/kids/sign-up/index.tsx`, A("registration")],
  [`${M}/app/(tabs)/kids/[childId]/invite.tsx`, A("guardian-invites")],
  [`${M}/app/(tabs)/kids/index.tsx`, A("kids")],
  [`${M}/app/(tabs)/kids/[childId]/invite.tsx`, A("guardian-invites")],
  [`${M}/app/(tabs)/kids/[childId]/hand-off.tsx`, A("guardians")],
  [`${M}/app/(tabs)/kids/[childId]/remove.tsx`, A("guardians")],
  [`${M}/app/(tabs)/kids/[childId]/edit.tsx`, A("kids")],
  ["e2e/runner/validate.ts", "shared"],
  ["e2e/flows/us1-01-signin-code.yaml", "none"],
  ["e2e/flows/_lib/admin-prompt.yaml", "none"],
  ["e2e/flows/_lib/enter-code.yaml", "none"],
  ["e2e/flows/TESTIDS.md", "none"],
  ["e2e/flows/_lib/notes.txt", undefined],
  ["e2e/flows/other/x.yaml", undefined],
  [`${M}/app/(tabs)/home/activity/chat-room/[id].tsx`, A("chat")],
  [`${M}/app/(tabs)/home/activity/chat-report/[id].tsx`, A("chat")],
  [`${M}/app/(tabs)/home/activity/index.tsx`, A("notices")],
  [`${M}/app/(tabs)/home/activity/_layout.tsx`, A("navigation")],
  [`${M}/app/(tabs)/home/account/edit.tsx`, A("notices")],
  [`${M}/app/(tabs)/home/chat/[teamId].tsx`, A("chat")],
  [`${M}/app/(tabs)/kids/chat/[teamId].tsx`, A("chat")],
  [`${M}/app/(tabs)/kids/[childId]/more.tsx`, A("kids")],
  [`${M}/app/(tabs)/home/index.tsx`, A("home")],
  [`${M}/app/(tabs)/schedule/index.tsx`, A("home")],
  [`${M}/app/(tabs)/home/kids/[childId]/teams/[teamId]/schedule.tsx`, A("schedules")],
  [`${M}/app/(tabs)/schedule/kids/[childId]/teams/[teamId]/events/[eventId].tsx`, A("schedules")],
  [`${M}/app/(tabs)/admin/orgs.tsx`, A("admin")],
  [`${M}/features/admin/AdminRoot.tsx`, A("admin")],
  [`${M}/features/coach/ManageRoot.tsx`, A("coach")],
  [`${M}/app/(tabs)/chat/_layout.tsx`, A("navigation")],
  [`${M}/app/(tabs)/chat/index.tsx`, A("chat")],
  [`${M}/app/(tabs)/admin/teams/[teamId]/index.tsx`, A("coach")],
  [`${M}/app/(tabs)/admin/teams/[teamId]/chat.tsx`, A("chat")],
  [`${M}/features/manage/todo.ts`, A("coach", "admin")],
  [`${M}/app/(tabs)/admin/teams/[teamId]/schedule.tsx`, A("schedules")],
  [`${M}/app/(tabs)/admin/teams/[teamId]/add-practice.tsx`, A("schedules")],
  [`${M}/app/(tabs)/admin/teams/[teamId]/events/[eventId]/edit.tsx`, A("schedules")],
  // migrations
  [`${MIG}065_65_roster_schema.sql`, A("rosters")],
  [`${MIG}041_41_authz_006.sql`, "shared"],
  [`${MIG}010_10_commands_core.sql`, "shared"],
  [`${MIG}055_55_mfa_elsewhere.sql`, A("admin")],
  [`${MIG}067_67_schedules.sql`, A("schedules")],
  [`${MIG}070_70_chat.sql`, A("chat")],
  [`${MIG}061_61_registration.sql`, A("registration")],
  [`${MIG}030_30_teams.sql`, A("teams")],
  [`${MIG}024_24_seasons.sql`, A("seasons")],
  [`${MIG}056_56_league.sql`, A("league")],
  [`${MIG}036_36_staff.sql`, A("staff")],
  // one per remaining area
  [`${M}/onboarding/Welcome.tsx`, A("auth")],
  [`${M}/features/children/ChildCard.tsx`, A("kids")],
  ["apps/api/src/routes/invites.ts", A("guardian-invites")],
  [`${M}/features/guardians/GuardianList.tsx`, A("guardians")],
  ["apps/api/src/routes/teams.ts", A("teams")],
  ["apps/api/src/routes/seasons.ts", A("seasons")],
  ["apps/api/src/routes/coach.ts", A("coach")],
  ["apps/api/src/routes/rosters.ts", A("rosters")],
  ["apps/api/src/routes/registrations.ts", A("registration")],
  [`${M}/features/staff/StaffList.tsx`, A("staff")],
  // special targets
  [`${M}/ui/Button.tsx`, "shared"],
  [`${M}/app/(tabs)/_layout.tsx`, "shared"],
  ["packages/theme/src/tokens.ts", "shared"],
  ["e2e/runner/harness.ts", "shared"],
  ["scripts/verify", "shared"],
  ["docs/x.md", "none"],
  ["specs/003-precise-testing/spec.md", "none"],
  ["apps/mobile/README.md", "none"],
  ["apps/api/test/foo.test.ts", "none"],
  ["supabase/tests/database/x.sql", "none"],
  ["e2e/test/select.test.ts", "none"],
  ["e2e/selection/areas.ts", "none"],
  ["e2e/two-device/alice-1-invite.yaml", "none"],
  ["e2e/runner/plans-011.ts", "plans"],
  ["e2e/runner/plans.ts", "plans"],
  ["supabase/migrations/20270101000074_74_x.sql", A("home")],
  ["supabase/migrations/20270101000075_75_x.sql", A("home")],
  ["packages/contracts/src/api/family.ts", A("home")],
  ["supabase/migrations/20270101000076_76_x.sql", A("fees")],
  ["supabase/migrations/20270101000078_78_x.sql", A("fees")],
  ["apps/mobile/src/app/(tabs)/kids/[childId]/pay.tsx", A("fees")],
  ["apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/index.tsx", A("fees")],
  ["apps/mobile/src/features/fees/PayStep.tsx", A("fees")],
  ["apps/api/src/routes/fees.ts", A("fees")],
  ["apps/api/src/routes/stripe.ts", A("fees")],
  ["apps/api/src/payments/webhooks.ts", A("fees")],
  ["apps/api/src/db/queries/fees.ts", A("fees")],
  ["packages/contracts/src/api/fees.ts", A("fees")],
  ["packages/domain/src/fees.ts", A("fees")],
  // a new migration nobody claimed yet is unmapped on purpose
  [
    "supabase/migrations/20270101000079_79_x.sql",
    A("guardian-invites", "admin", "staff", "notices", "home"),
  ],
  [
    "supabase/migrations/20270101000080_80_x.sql",
    A("guardian-invites", "admin", "staff", "notices", "home"),
  ],
  ["supabase/migrations/20270101000081_81_x.sql", "shared"],
  ["supabase/migrations/20270101000082_82_x.sql", "shared"],
  // a new migration nobody claimed yet is unmapped on purpose
  ["supabase/migrations/20270101000099_99_x.sql", undefined],
];

for (const [path, want] of TABLE) {
  test(`FR-003 classify ${path} -> ${JSON.stringify(want)}`, () => {
    assert.deepEqual(classify(path), want);
  });
}

test("FR-003 the area list has no duplicates and no retired admin-mfa area (026)", () => {
  assert.equal(new Set(AREAS).size, AREAS.length);
  assert.ok(!(AREAS as readonly string[]).includes("admin-mfa"));
  for (const a of [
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
  ])
    assert.ok((AREAS as readonly string[]).includes(a), a);
});

test("FR-003 CORE is the three journeys of plan D6", () => {
  assert.deepEqual(CORE, [
    "us1-01-signin-code",
    "us2-03-accept-confirm",
    "admin-us2-02-accept-confirm",
  ]);
});

test("FR-004 every rule targets a known area, shared, none or plans, and there is no catch-all", () => {
  for (const r of RULES) {
    if (typeof r.to !== "string")
      for (const a of r.to.areas)
        assert.ok((AREAS as readonly string[]).includes(a), `${r.glob}: ${a}`);
    assert.ok(!["**", "**/*", "*"].includes(r.glob), `catch-all ${r.glob}`);
  }
});
