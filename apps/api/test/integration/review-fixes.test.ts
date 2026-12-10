// areas: admin, seasons, teams, staff, coach
/**
 * Review-round coverage (006): S2 nobody confirms their own acceptance, C1 copying a season copies no coaches, C2 moving a
 * staffed team keeps its coaches, P5d an invite with no roleKey gets the role that manages staff, from role data.
 */
import { randomUUID } from "node:crypto";
import { CoachTeamDetail, MyTeamsResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  acceptAs,
  addCoAdminWithMfa,
  coachUser,
  createSeason,
  expectError,
  inviteCoach,
  parsed,
  seasonDetail,
  staffPageOf,
  staffWorld,
  teamStaffOf,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const T34N = "3rd–4th Navy";

describe("[review S2, 002 FR-016] nobody confirms their own acceptance", () => {
  it("an admin who accepted a coach invite cannot confirm or reject it; another admin can", async () => {
    const sw = await staffWorld(w, "rf-self");
    const o = sw.org.orgId;
    const marcus = await w.signIn("rf-self-m");
    await addCoAdminWithMfa(sw.admin, o, marcus);
    const inv = await inviteCoach(sw.admin, o, sw.team[T34N] as string, marcus, {
      position: "assistant",
    });
    expect(await acceptAs(marcus, inv.token)).toBe("awaiting_confirmation");
    expectError(await marcus.post(`/v1/admin/invites/${inv.inviteId}/confirm`), 404, "not_found");
    expectError(await marcus.post(`/v1/admin/invites/${inv.inviteId}/reject`), 404, "not_found");
    expect(await teamStaffOf(sw.admin, o, sw.seasonId, sw.team[T34N] as string)).toHaveLength(1); // still just the awaiting invite
    const conf = await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`);
    expect(conf.status, JSON.stringify(conf.body)).toBe(200);
    const members = (await teamStaffOf(sw.admin, o, sw.seasonId, sw.team[T34N] as string)).filter(
      (e) => e.kind === "member",
    );
    expect(members).toHaveLength(1);
  });
});

describe("[spec edge case] copying a season copies teams, never coaches", () => {
  it("[C1] the copy's teams have no staff and no coach reads them; the source keeps its coaches", async () => {
    const sw = await staffWorld(w, "rf-copy");
    const o = sw.org.orgId;
    const luis = await coachUser(w, sw.admin, sw, sw.team[T34N] as string, "head", "rf-copy-l", {
      firstName: "Luis",
      lastName: "Ortega",
    });
    const copy = await createSeason(sw.admin, o, {
      name: "Fall 2028",
      startDate: "2028-08-01",
      endDate: "2028-11-12",
      ageAsOf: "2028-09-01",
      copyFromSeasonId: sw.seasonId,
      copyTeams: true,
    });
    expect(copy.teamCount).toBe(8);
    for (const t of copy.divisions.flatMap((d) => d.teams)) {
      expect(await teamStaffOf(sw.admin, o, copy.id, t.id), t.name).toEqual([]);
    }
    const staffPage = await staffPageOf(sw.admin, o, copy.id);
    expect(staffPage.seasonId).toBe(copy.id);
    expect(staffPage.people.flatMap((p) => p.assignments)).toEqual([]);
    const mine = parsed(await luis.coach.get("/v1/teams"), 200, MyTeamsResponse);
    expect(mine.orgs[0]?.seasons.map((s) => s.season.id)).toEqual([sw.seasonId]);
    expect(
      (await teamStaffOf(sw.admin, o, sw.seasonId, sw.team[T34N] as string)).filter(
        (e) => e.kind === "member",
      ),
    ).toHaveLength(1);
  });
});

describe("[spec edge case] moving a staffed team to another division keeps its coaches", () => {
  it("[C2] team page, Staff page and the coach's own list all still show them", async () => {
    const sw = await staffWorld(w, "rf-move");
    const o = sw.org.orgId;
    const navy = sw.team[T34N] as string;
    const luis = await coachUser(w, sw.admin, sw, navy, "head", "rf-move-l", {
      firstName: "Luis",
      lastName: "Ortega",
    });
    const kendra = await coachUser(w, sw.admin, sw, navy, "assistant", "rf-move-k", {
      firstName: "Kendra",
      lastName: "Price",
    });
    const season = await seasonDetail(sw.admin, o, sw.seasonId);
    const version = season.divisions.flatMap((d) => d.teams).find((t) => t.id === navy)
      ?.version as number;
    const res = await sw.admin.patch(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}/teams/${navy}`, {
      divisionId: sw.division["5th"],
      expectedVersion: version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const moved = (await seasonDetail(sw.admin, o, sw.seasonId)).divisions.find(
      (d) => d.id === sw.division["5th"],
    );
    expect(moved?.teams.some((t) => t.id === navy)).toBe(true);
    const members = (await teamStaffOf(sw.admin, o, sw.seasonId, navy)).filter(
      (e) => e.kind === "member",
    );
    expect(members.map((m) => m.kind === "member" && m.adultId).sort()).toEqual(
      [luis.coach.userId, kendra.coach.userId].sort(),
    );
    const people = (await staffPageOf(sw.admin, o, sw.seasonId)).people;
    for (const c of [luis, kendra]) {
      expect(
        people.find((p) => p.adultId === c.coach.userId)?.assignments.map((a) => a.teamName),
      ).toEqual([T34N]);
    }
    for (const c of [luis, kendra]) {
      const mine = parsed(await c.coach.get("/v1/teams"), 200, MyTeamsResponse);
      expect(mine.orgs[0]?.seasons[0]?.teams.map((t) => t.teamId)).toEqual([navy]);
      const page = parsed(await c.coach.get(`/v1/teams/${navy}`), 200, CoachTeamDetail);
      expect(page.division.name).toBe("5th");
      expect(page.staff).toHaveLength(2);
    }
  });
});

describe("[review P5d] an invite with no roleKey takes the role that manages staff, from role data", () => {
  it("is the admin role for 002's callers", async () => {
    const sw = await staffWorld(w, "rf-default");
    const o = sw.org.orgId;
    const res = await sw.admin.post(`/v1/admin/orgs/${o}/invites`, {
      id: randomUUID(),
      inviteeName: "Pat Default",
      contact: { kind: "email", value: "pat-default@invite.example.test" },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((res.body as { invite: { roleKey: string } }).invite.roleKey).toBe("org_admin");
  });
});
