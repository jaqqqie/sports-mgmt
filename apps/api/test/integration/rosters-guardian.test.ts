// areas: rosters, registration
/**
 * [US4-AS1..AS4, FR-013, FR-014, Principle II and V] The guardian sees the child's team on the Seasons row: GET /v1/children/:childId/registrations gains `team`
 * ({name, staffGroups}, or null on no team). Coaches by name, head first, grouped by the role's own labels from data; never a contact, an id or a role key;
 * never another child. Only staff in a role that holds `own_teams.read` appear (the Teams tab's definition of a coach), so a future team role stays off a
 * family's screen until a permission says otherwise (analysis F8).
 */
import { randomUUID } from "node:crypto";
import { ChildRegistrationsResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { registerOk } from "./_registration-util.js";
import {
  allNotices,
  coachOf,
  D34,
  enrol,
  NAVY,
  putOn,
  type RosterWorld,
  rosterNotices,
  rosterWorld,
  textOf,
  WHITE,
} from "./_roster-util.js";
import { acceptAs, defineTestRole, expectError, parsed, seasonDetail, teamIdOf } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

type Team = {
  name: string;
  staffGroups: { label: string; pluralLabel: string; people: Record<string, unknown>[] }[];
} | null;
interface Item {
  id: string;
  orgName: string;
  seasonName: string;
  team: Team;
}
const registrationsOf = async (g: Actor, childId: string) => {
  const res = await g.get<{ items: Item[] }>(`/v1/children/${childId}/registrations`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res;
};

/** Priya's Leo: on Navy in org A (Luis head, Kendra and Anna assistants), registered with no team in org B. Sam is the second guardian. */
async function family(tag: string) {
  const a = await rosterWorld(w, `${tag}-a`);
  const b = await rosterWorld(w, `${tag}-b`);
  const priya = await w.signIn(`${tag}-priya`);
  const sam = await w.signIn(`${tag}-sam`);
  const leoA = await enrol(w, a, priya, {
    first: "Leo",
    last: "Ortega",
    grade: "3",
    division: D34,
  });
  await w.addGuardian(leoA.childId, priya, sam);
  const inB = await registerOk(priya, b.code, leoA.childId, {
    grade: "3",
    divisionId: b.division[D34] as string,
  });
  // the assistants first, the head last: the order of the answer must not be the order they joined
  const kendra = await coachOf(w, a, `${tag}-kendra`, NAVY, "assistant", {
    firstName: "Kendra",
    lastName: "Price",
  });
  const anna = await coachOf(w, a, `${tag}-anna`, NAVY, "assistant", {
    firstName: "Anna",
    lastName: "Quill",
  });
  const luis = await coachOf(w, a, `${tag}-luis`, NAVY, "head", {
    firstName: "Luis",
    lastName: "Ortega",
  });
  await putOn(a, leoA.registrationId, NAVY);
  return { a, b, priya, sam, leo: leoA, inB, kendra, anna, luis };
}

const org = (items: Item[], name: string) => items.find((i) => i.orgName === name);

describe("[US4-AS1, FR-013] the team and its coaches on each Seasons row", () => {
  it("a child on a team in one org and on none in the other: each row shows its own; both guardians see the same", async () => {
    const x = await family("rg-two");
    for (const g of [x.priya, x.sam]) {
      const res = await registrationsOf(g, x.leo.childId);
      parsed(res, 200, ChildRegistrationsResponse);
      const { items } = res.body;
      expect(items).toHaveLength(2);
      expect(org(items, x.a.org.orgName)?.team?.name).toBe(NAVY);
      expect(org(items, x.b.org.orgName)?.team).toBeNull();
    }
  });

  it("head first, then the others by first name; one group named by the role's own labels, singular and plural both sent", async () => {
    const x = await family("rg-order");
    const team = org(
      (await registrationsOf(x.priya, x.leo.childId)).body.items,
      x.a.org.orgName,
    )?.team;
    expect(team?.staffGroups).toEqual([
      {
        label: "Coach",
        pluralLabel: "Coaches",
        people: [
          { firstName: "Luis", lastName: "Ortega", isHead: true },
          { firstName: "Anna", lastName: "Quill", isHead: false },
          { firstName: "Kendra", lastName: "Price", isHead: false },
        ],
      },
    ]);
  });

  it("a team with no coach: the name and no groups", async () => {
    const x = await family("rg-nocoach");
    const kid = await enrol(w, x.a, x.priya, {
      first: "Sofia",
      last: "Ortega",
      grade: "4",
      division: D34,
    });
    await putOn(x.a, kid.registrationId, WHITE);
    const row = (await registrationsOf(x.priya, kid.childId)).body.items[0];
    expect(row?.team).toEqual({ name: WHITE, staffGroups: [] });
  });

  it("[FR-013] no contact, no id, no role key, nobody else: the team holds exactly {name, staffGroups}, a group {label, pluralLabel, people}, a person {firstName, lastName, isHead}", async () => {
    const x = await family("rg-keys");
    // a teammate on the same team: never shown
    const mate = await enrol(w, x.a, x.priya, {
      first: "Ava",
      last: "Nguyen",
      grade: "4",
      division: D34,
    });
    await putOn(x.a, mate.registrationId, NAVY);
    const res = await registrationsOf(x.priya, x.leo.childId);
    const team = org(res.body.items, x.a.org.orgName)?.team as NonNullable<Team>;
    expect(Object.keys(team).sort()).toEqual(["name", "staffGroups"]);
    for (const grp of team.staffGroups) {
      expect(Object.keys(grp).sort()).toEqual(["label", "people", "pluralLabel"]);
      for (const p of grp.people)
        expect(Object.keys(p).sort()).toEqual(["firstName", "isHead", "lastName"]);
    }
    const text = textOf(res);
    for (const c of [x.luis.coach, x.kendra.coach, x.anna.coach]) {
      expect(text).not.toContain(c.email);
      expect(text).not.toContain(c.phone);
      expect(text).not.toContain(c.userId);
    }
    expect(text).not.toContain("Nguyen");
    expect(text).not.toContain(mate.childId);
    expect(text).not.toMatch(/"(roleKey|key|adultId|email|phone|position)"/);
  });
});

describe("[US4-AS3] the row follows the team, with no notice", () => {
  it("a rename and a coach stepping down show on the next load; the guardian is told nothing about either", async () => {
    const x = await family("rg-live");
    const before = (await allNotices(x.priya)).length;
    const samBefore = (await allNotices(x.sam)).length;
    const page = await seasonDetail(x.a.admin, x.a.org.orgId, x.a.seasonId);
    const navy = page.divisions.flatMap((d) => d.teams).find((t) => t.id === x.a.team[NAVY]);
    const ren = await x.a.admin.patch(
      `/v1/admin/orgs/${x.a.org.orgId}/seasons/${x.a.seasonId}/teams/${x.a.team[NAVY]}`,
      { name: "3rd–4th Navy Blue", expectedVersion: navy?.version },
    );
    expect(ren.status, JSON.stringify(ren.body)).toBe(200);
    const step = await x.kendra.coach.post(`/v1/teams/${x.a.team[NAVY]}/step-down`, {
      assignmentId: x.kendra.assignmentId,
      expectedVersion: 1,
    });
    expect(step.status, JSON.stringify(step.body)).toBe(200);
    const team = org(
      (await registrationsOf(x.priya, x.leo.childId)).body.items,
      x.a.org.orgName,
    )?.team;
    expect(team?.name).toBe("3rd–4th Navy Blue");
    expect(team?.staffGroups[0]?.people.map((p) => p.firstName)).toEqual(["Luis", "Anna"]);
    expect((await allNotices(x.priya)).length).toBe(before);
    expect((await allNotices(x.sam)).length).toBe(samBefore);
  });
  it("taken off a team: the row goes back to no team", async () => {
    const x = await family("rg-off");
    await putOn(x.a, x.leo.registrationId, null);
    expect(
      org((await registrationsOf(x.priya, x.leo.childId)).body.items, x.a.org.orgName)?.team,
    ).toBeNull();
  });
});

describe("[US4-AS2] the notice opens the child", () => {
  it("the roster notice's target is the child (never the org's admin area), for every guardian", async () => {
    const x = await family("rg-target");
    for (const g of [x.priya, x.sam]) {
      const [n] = await rosterNotices(g);
      expect(n?.kind).toBe("registration_team_put_on");
      expect(n?.target).toEqual({ type: "child", childId: x.leo.childId });
      expect(n?.organizationId).toBeNull();
    }
  });
});

describe("[US4-AS4, FR-014] nobody else reads the team through the guardian view", () => {
  it("another family, a coach of that team, the org's admin and a stranger: 404", async () => {
    const x = await family("rg-others");
    const other = await w.signIn("rg-others-other");
    await w.createChild(other, { firstName: "Not", lastName: "Leo" });
    for (const who of [
      other,
      x.luis.coach,
      x.kendra.coach,
      x.a.admin,
      x.b.admin,
      await w.signIn("rg-others-olga"),
    ])
      expectError(await who.get(`/v1/children/${x.leo.childId}/registrations`), 404, "not_found");
  });
  it("a guardian removed from the child loses the view", async () => {
    const x = await family("rg-removed");
    const detail = (
      await x.priya.get<{ guardians: { guardianshipId: string; adultId: string }[] }>(
        `/v1/children/${x.leo.childId}`,
      )
    ).body;
    const gid = detail.guardians.find((g) => g.adultId === x.sam.userId)?.guardianshipId;
    expect(
      (await x.priya.post(`/v1/children/${x.leo.childId}/guardians/${gid}/remove`)).status,
    ).toBeLessThan(300);
    expectError(await x.sam.get(`/v1/children/${x.leo.childId}/registrations`), 404, "not_found");
  });
});

/** invite (no position: the role has none), accept, confirm: a holder of `roleKey` on the team. */
async function holder(
  rw: RosterWorld,
  roleKey: string,
  teamId: string,
  tag: string,
): Promise<Actor> {
  const who = await w.signIn(tag, {
    profile: {
      firstName: "Mo",
      lastName: "Manager",
      phone: `+1512555${String(Math.floor(1000 + Math.random() * 9000))}`,
    },
  });
  const res = await rw.admin.post(`/v1/admin/orgs/${rw.org.orgId}/invites`, {
    id: randomUUID(),
    inviteeName: "Mo Manager",
    contact: { kind: "email", value: who.email },
    roleKey,
    teamId,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const out = res.body as { inviteUrl: string; invite: { inviteId: string } };
  expect(await acceptAs(who, out.inviteUrl.split("#t=")[1] as string)).toBe(
    "awaiting_confirmation",
  );
  expect((await rw.admin.post(`/v1/admin/invites/${out.invite.inviteId}/confirm`)).status).toBe(
    200,
  );
  return who;
}

describe("[analysis F8, FR-010] only staff in a role that holds own_teams.read are coaches to a family", () => {
  it("a team role without it is left out; giving the role the permission puts it on the row under its own label, with no code change", async () => {
    const x = await family("rg-role");
    const roleKey = await defineTestRole(w, {
      label: "Team manager",
      pluralLabel: "Team managers",
      description: "Helps run a team.",
      permissions: [],
      sortOrder: 32000,
    });
    await holder(x.a, roleKey, x.a.team[NAVY] as string, "rg-role-mo");
    // the page of the admin shows the person on the team; the family does not see them
    const page = await seasonDetail(x.a.admin, x.a.org.orgId, x.a.seasonId);
    const staff =
      page.divisions.flatMap((d) => d.teams).find((t) => teamIdOf(page, NAVY) === t.id)?.staff ??
      [];
    expect(staff.some((s) => s.kind === "member" && s.roleKey === roleKey)).toBe(true);
    const before = org(
      (await registrationsOf(x.priya, x.leo.childId)).body.items,
      x.a.org.orgName,
    )?.team;
    expect(before?.staffGroups.map((g) => g.label)).toEqual(["Coach"]);
    expect(textOf(await registrationsOf(x.priya, x.leo.childId))).not.toContain("Manager");
    await defineTestRole(w, {
      key: roleKey,
      label: "Team manager",
      pluralLabel: "Team managers",
      description: "Helps run a team.",
      permissions: ["own_teams.read"],
      sortOrder: 32000,
    });
    const after = org(
      (await registrationsOf(x.priya, x.leo.childId)).body.items,
      x.a.org.orgName,
    )?.team;
    expect(after?.staffGroups.map((g) => g.label)).toEqual(["Coach", "Team manager"]);
    expect(after?.staffGroups[1]).toEqual({
      label: "Team manager",
      pluralLabel: "Team managers",
      people: [{ firstName: "Mo", lastName: "Manager", isHead: false }],
    });
  });
});
