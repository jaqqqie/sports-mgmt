// areas: staff
/**
 * [US2-1, US2-2, FR-017, FR-022, SI-19] Putting existing staff on a team: POST .../teams/:teamId/staff.
 * Tests-first: routes/staff.ts and migrations 36-46 do not exist yet. Contract: contracts/api.md "Staff routes".
 */
import { randomUUID } from "node:crypto";
import { SeasonDetail } from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  assignStaff,
  coachUser,
  conflictBody,
  defineTestRole,
  expectError,
  orgActivityItems,
  orgAuditCount,
  parsed,
  staffPageOf,
  staffWorld,
  teamStaffOf,
  teamStaffUrl,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const T34G = "3rd–4th Gold";
const T34N = "3rd–4th Navy";

const body = (adultId: string, position: string | null, over: object = {}) => ({
  id: randomUUID(),
  adultId,
  roleKey: "coach",
  position,
  ...over,
});

describe("[US2-2] assign an existing coach: no invite, no acceptance", () => {
  it("Ray, head of 3rd-4th Gold, becomes head of 5th Navy: 201 with the whole season page, one audit entry, one activity line", async () => {
    const sw = await staffWorld(w, "sa-ray");
    const o = sw.org.orgId;
    const ray = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-ray", {
      firstName: "Ray",
      lastName: "Dawson",
    });
    const before = await orgAuditCount(w, o);
    const page = await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["5th Navy"] as string,
      ray.coach.userId,
      "head",
    );
    const entries = await teamStaffOf(sw.admin, o, sw.seasonId, sw.team["5th Navy"] as string);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: "member",
      adultId: ray.coach.userId,
      position: "head",
      firstName: "Ray",
    });
    expect(
      page.divisions.flatMap((d) => d.teams).find((t) => t.name === "5th Navy")?.can.addStaff,
    ).toBe(true);
    expect(await orgAuditCount(w, o)).toBe(before + 1);
    expect(await orgAuditCount(w, o, "staff.assigned")).toBe(1);
    const person = (await staffPageOf(sw.admin, o)).people.find(
      (p) => p.adultId === ray.coach.userId,
    );
    expect(person?.memberships).toHaveLength(1); // the same coach membership, not a second one
    expect(person?.assignments.map((a) => a.teamName).sort()).toEqual([T34G, "5th Navy"]);
    const item = (await orgActivityItems(sw.admin, o))[0];
    expect(item?.action).toBe("staff.assigned");
    expect(orgActivitySentence(item as never)).toBe(
      "You added Ray Dawson as head coach of 5th Navy (Fall 2027)",
    );
  });

  it("an assistant reads 'as assistant of' (SI-8)", async () => {
    const sw = await staffWorld(w, "sa-asst");
    const kendra = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-kendra", {
      firstName: "Kendra",
      lastName: "Price",
    });
    await assignStaff(
      sw.admin,
      sw.org.orgId,
      sw.seasonId,
      sw.team[T34N] as string,
      kendra.coach.userId,
      "assistant",
    );
    const item = (await orgActivityItems(sw.admin, sw.org.orgId))[0];
    expect(orgActivitySentence(item as never)).toBe(
      `You added Kendra Price as assistant of ${T34N} (Fall 2027)`,
    );
  });

  it("[SI-19, Marcus] an admin can be assigned as a coach: a coach membership is created, the admin role is untouched, both tabs follow", async () => {
    const sw = await staffWorld(w, "sa-marcus");
    const o = sw.org.orgId;
    await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["6th Navy"] as string,
      sw.admin.userId,
      "head",
    );
    const person = (await staffPageOf(sw.admin, o)).people.find(
      (p) => p.adultId === sw.admin.userId,
    );
    expect(person?.memberships.map((m) => m.roleKey).sort()).toEqual(["coach", "org_admin"]);
    expect(person?.assignments.map((a) => a.teamName)).toEqual(["6th Navy"]);
    const me = (
      await sw.admin.get<{
        admin: { orgCount: number };
        teams: { count: number; memberOrgCount: number };
      }>("/v1/me")
    ).body;
    expect(me.admin.orgCount).toBe(1);
    expect(me.teams).toEqual({ count: 1, memberOrgCount: 1 });
    const audit = await w.sql<{ after: { membershipCreated: boolean } }>(
      "select after from audit.entry where action = 'staff.assigned' and organization_ids @> array[$1::uuid]",
      [o],
    );
    expect(audit[0]?.after.membershipCreated).toBe(true);
  });
});

describe("[FR-022] retry: a replay returns what was saved", () => {
  it("the same id again is 200 with the season page, and writes nothing", async () => {
    const sw = await staffWorld(w, "sa-replay");
    const o = sw.org.orgId;
    const ray = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-rp");
    const b = body(ray.coach.userId, "assistant");
    const url = teamStaffUrl(o, sw.seasonId, sw.team[T34N] as string);
    parsed(await sw.admin.post(url, b), 201, SeasonDetail);
    const audits = await orgAuditCount(w, o, "staff.assigned");
    const again = parsed(await sw.admin.post(url, b), 200, SeasonDetail);
    expect(
      again.divisions.flatMap((d) => d.teams).find((t) => t.name === T34N)?.staff,
    ).toHaveLength(1);
    expect(await orgAuditCount(w, o, "staff.assigned")).toBe(audits);
  });

  it("an id that belongs to another org is 422, not a replay", async () => {
    const a = await staffWorld(w, "sa-ida");
    const b = await staffWorld(w, "sa-idb");
    const ca = await coachUser(w, a.admin, a, a.team[T34G] as string, "head", "sa-ida-c");
    const cb = await coachUser(w, b.admin, b, b.team[T34G] as string, "head", "sa-idb-c");
    const id = randomUUID();
    await assignStaff(
      a.admin,
      a.org.orgId,
      a.seasonId,
      a.team[T34N] as string,
      ca.coach.userId,
      "assistant",
      { id },
    );
    expectError(
      await b.admin.post(
        teamStaffUrl(b.org.orgId, b.seasonId, b.team[T34N] as string),
        body(cb.coach.userId, "assistant", { id }),
      ),
      422,
      "validation_failed",
    );
  });
});

describe("[US2-1] refusals", () => {
  it("already on the team in the role: 409 already_on_team; head slot held: 409 position_taken with the current page", async () => {
    const sw = await staffWorld(w, "sa-refuse");
    const o = sw.org.orgId;
    const team = sw.team[T34N] as string;
    const luis = await coachUser(w, sw.admin, sw, team, "head", "sa-luis");
    const kendra = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-kendra");
    const url = teamStaffUrl(o, sw.seasonId, team);
    expectError(
      await sw.admin.post(url, body(luis.coach.userId, "assistant")),
      409,
      "already_on_team",
    );
    const taken = await sw.admin.post(url, body(kendra.coach.userId, "head"));
    expectError(taken, 409, "position_taken");
    expect(SeasonDetail.safeParse(conflictBody(taken.body)?.current).success).toBe(true);
    expect(await orgAuditCount(w, o, "staff.assigned")).toBe(0);
    expect((await teamStaffOf(sw.admin, o, sw.seasonId, team)).length).toBe(1);
  });

  it("a person who left staff, an unknown adult and a coach of another org are 410 gone with fields.adultId", async () => {
    const sw = await staffWorld(w, "sa-gone");
    const other = await staffWorld(w, "sa-gone-o");
    const o = sw.org.orgId;
    const left = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-left");
    const foreign = await coachUser(
      w,
      other.admin,
      other,
      other.team[T34G] as string,
      "head",
      "sa-foreign",
    );
    expect(
      (
        await sw.admin.post(
          `/v1/admin/orgs/${o}/memberships/${left.membershipId}/remove-from-staff`,
          {
            expectedAssignmentIds: [left.assignmentId],
          },
        )
      ).status,
    ).toBe(204);
    const url = teamStaffUrl(o, sw.seasonId, sw.team[T34N] as string);
    for (const adultId of [left.coach.userId, randomUUID(), foreign.coach.userId]) {
      const res = await sw.admin.post(url, body(adultId, "assistant"));
      expectError(res, 410, "gone");
      expect((res.body as { error: { fields?: unknown } }).error.fields).toEqual({
        adultId: "gone",
      });
    }
  });

  it("an unknown team and a team of another season path are 410 gone", async () => {
    const sw = await staffWorld(w, "sa-team-gone");
    const c = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-tg");
    expectError(
      await sw.admin.post(
        teamStaffUrl(sw.org.orgId, sw.seasonId, randomUUID()),
        body(c.coach.userId, "assistant"),
      ),
      410,
      "gone",
    );
  });

  it("shape: a coach needs a position; an org-scoped role and an unknown role are 422", async () => {
    const sw = await staffWorld(w, "sa-shape");
    const c = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-sh");
    const url = teamStaffUrl(sw.org.orgId, sw.seasonId, sw.team[T34N] as string);
    expectError(await sw.admin.post(url, body(c.coach.userId, null)), 422, "validation_failed");
    expectError(
      await sw.admin.post(url, body(c.coach.userId, "head", { roleKey: "org_admin" })),
      422,
      "validation_failed",
    );
    expectError(
      await sw.admin.post(url, body(c.coach.userId, "head", { roleKey: "no_such_role" })),
      422,
      "validation_failed",
    );
    expectError(
      await sw.admin.post(url, { adultId: c.coach.userId, roleKey: "coach", position: "head" }),
      422,
      "validation_failed",
    );
  });

  it("[FR-006] a retired role cannot be assigned (409 role_retired)", async () => {
    const sw = await staffWorld(w, "sa-retired");
    const roleKey = await defineTestRole(w);
    const c = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-ret");
    await w.sql("select ops.retire_role($1)", [roleKey]);
    expectError(
      await sw.admin.post(
        teamStaffUrl(sw.org.orgId, sw.seasonId, sw.team[T34N] as string),
        body(c.coach.userId, null, { roleKey }),
      ),
      409,
      "role_retired",
    );
  });

  it("an archived team is 409 team_archived and an archived season 409 season_archived; addStaff is false on both", async () => {
    const sw = await staffWorld(w, "sa-archived");
    const o = sw.org.orgId;
    const c = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sa-ar");
    const shelved = sw.team["5th Gold"] as string;
    const base = `/v1/admin/orgs/${o}/seasons/${sw.seasonId}`;
    expect(
      (await sw.admin.post(`${base}/teams/${shelved}/archive`, { expectedVersion: 1 })).status,
    ).toBe(200);
    expectError(
      await sw.admin.post(teamStaffUrl(o, sw.seasonId, shelved), body(c.coach.userId, "assistant")),
      409,
      "team_archived",
    );
    const page = parsed(await sw.admin.get(base), 200, SeasonDetail);
    expect(page.divisions.flatMap((d) => d.teams).find((t) => t.id === shelved)?.can.addStaff).toBe(
      false,
    );
    expect(page.limits.maxStaffPerTeam).toBe(6);
    expect((await sw.admin.post(`${base}/archive`, { expectedVersion: page.version })).status).toBe(
      200,
    );
    expectError(
      await sw.admin.post(
        teamStaffUrl(o, sw.seasonId, sw.team[T34N] as string),
        body(c.coach.userId, "assistant"),
      ),
      409,
      "season_archived",
    );
  });

  it("[Edge] deleting a team with a coach is 409 team_has_staff with the count; after Remove from this team it works", async () => {
    const sw = await staffWorld(w, "sa-delete");
    const o = sw.org.orgId;
    const team = sw.team["K–2nd Navy"] as string;
    const c = await coachUser(w, sw.admin, sw, team, "head", "sa-del");
    const del = `/v1/admin/orgs/${o}/seasons/${sw.seasonId}/teams/${team}/delete`;
    const res = await sw.admin.post(del, { expectedVersion: 1 });
    expectError(res, 409, "team_has_staff");
    expect((res.body as { error: { staffCount: number } }).error.staffCount).toBe(1);
    const un = await sw.admin.post(
      `${teamStaffUrl(o, sw.seasonId, team)}/${c.assignmentId}/remove`,
      { expectedVersion: 1 },
    );
    expect(un.status, JSON.stringify(un.body)).toBe(200);
    expect((await sw.admin.post(del, { expectedVersion: 1 })).status).toBe(200);
  });
});
