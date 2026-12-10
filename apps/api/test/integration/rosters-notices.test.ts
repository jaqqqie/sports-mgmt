// areas: rosters, notices
/**
 * [FR-015, FR-016, FR-017, SC-006, US1-AS3..5, US4-AS2] Each put-on, move and take-off writes exactly one audit entry, one org activity line, one line in the
 * child's activity and one notice to every guardian of the child except the one who acted; no notice to a coach or an admin; push carries no names.
 * Spec examples: "Boerne Youth Chargers put Zoe on 3rd-4th Navy for Fall 2027."; "...moved Leo from 3rd-4th Gold to 3rd-4th Navy..."; "...took Ava off 3rd-4th Navy...".
 * Notices and the activity read as a guardian reads them (the child's page), the org's lines as an admin reads them.
 */
import { NoticesResponse, PUSH_BODY, PushMessage } from "@sm/contracts";
import { activityLines, orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  childActivity,
  coachOf,
  currentItems,
  D34,
  divisionRoster,
  enrol,
  GOLD,
  NAVY,
  orgActivityRaw,
  rosterNotices,
  rosterWorld,
  setTeam,
  setTeamOk,
  teamAudit,
  versionOf,
} from "./_roster-util.js";
import { addCoAdminWithMfa, parsed, registerGuardianPhone } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

/** Zoe Martinez (grade 3, 3rd-4th) with two guardians, Luis the head coach of Navy, a second admin. Nothing is on a team yet. */
async function family(tag: string) {
  const rw = await rosterWorld(w, tag);
  const priya = await w.signIn(`${tag}-priya`);
  const sam = await w.signIn(`${tag}-sam`);
  const zoe = await enrol(w, rw, priya, {
    first: "Zoe",
    last: "Martinez",
    grade: "3",
    division: D34,
  });
  await w.addGuardian(zoe.childId, priya, sam);
  const luis = (
    await coachOf(w, rw, `${tag}-luis`, NAVY, "head", { firstName: "Luis", lastName: "Ortega" })
  ).coach;
  const ida = await w.signIn(`${tag}-ida`);
  await addCoAdminWithMfa(rw.admin, rw.org.orgId, ida);
  return { rw, o: rw.org.orgId, s: rw.seasonId, priya, sam, zoe, luis, ida };
}
type Family = Awaited<ReturnType<typeof family>>;

/** put on Navy, move to Gold, take off: the three changes of one child, by `rw.admin`. */
async function threeChanges(x: Family) {
  const { rw, o, s, zoe } = x;
  const put = await setTeamOk(
    rw.admin,
    o,
    s,
    zoe.registrationId,
    await versionOf(rw.admin, o, s, zoe.registrationId),
    rw.team[NAVY] as string,
  );
  const moved = await setTeamOk(
    rw.admin,
    o,
    s,
    zoe.registrationId,
    put.version,
    rw.team[GOLD] as string,
  );
  await setTeamOk(rw.admin, o, s, zoe.registrationId, moved.version, null);
}

describe("[FR-016, SC-006] a notice for every guardian but the actor, and for no one else", () => {
  it("both guardians get one notice per change with exactly the spec's params; the target is the child, not the org", async () => {
    const x = await family("rn-guardians");
    await threeChanges(x);
    const org = x.rw.org.orgName;
    for (const g of [x.priya, x.sam]) {
      const got = (await rosterNotices(g)).map((n) => n.kind).reverse();
      expect(got).toEqual([
        "registration_team_put_on",
        "registration_team_moved",
        "registration_team_taken_off",
      ]);
      const [off, moved, put] = await rosterNotices(g);
      expect(put?.params).toEqual({
        childFirstName: "Zoe",
        orgName: org,
        seasonName: "Fall 2027",
        teamName: NAVY,
      });
      expect(moved?.params).toEqual({
        childFirstName: "Zoe",
        orgName: org,
        seasonName: "Fall 2027",
        fromTeamName: NAVY,
        teamName: GOLD,
      });
      // a take-off names the team LEFT
      expect(off?.params).toEqual({
        childFirstName: "Zoe",
        orgName: org,
        seasonName: "Fall 2027",
        teamName: GOLD,
      });
      for (const n of [put, moved, off]) {
        expect(n?.audience).toBe("guardian");
        expect(n?.childId).toBe(x.zoe.childId);
        expect(n?.organizationId).toBeNull();
        expect(n?.target).toEqual({ type: "child", childId: x.zoe.childId });
      }
      // and every one parses as a notice of the contract
      parsed(await g.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse);
    }
  });

  it("the admin who acted, a second admin and the team's coach get none; neither does a guardian of another child", async () => {
    const x = await family("rn-others");
    const stranger = await w.signIn("rn-others-stranger");
    await enrol(w, x.rw, stranger, { first: "Other", last: "Child", grade: "4", division: D34 });
    await threeChanges(x);
    for (const who of [x.rw.admin, x.ida, x.luis, stranger])
      expect(await rosterNotices(who)).toEqual([]);
  });

  it("[US1-AS3] an admin who is also the child's guardian gets no notice for their own action; the other guardian gets one", async () => {
    const rw = await rosterWorld(w, "rn-adminguardian");
    const sam = await w.signIn("rn-adminguardian-sam");
    const kid = await enrol(w, rw, rw.admin, {
      first: "Mia",
      last: "Castillo",
      grade: "3",
      division: D34,
    });
    await w.addGuardian(kid.childId, rw.admin, sam);
    await setTeamOk(
      rw.admin,
      rw.org.orgId,
      rw.seasonId,
      kid.registrationId,
      await versionOf(rw.admin, rw.org.orgId, rw.seasonId, kid.registrationId),
      rw.team[NAVY] as string,
    );
    expect(await rosterNotices(rw.admin)).toEqual([]);
    expect((await rosterNotices(sam)).map((n) => n.kind)).toEqual(["registration_team_put_on"]);
    // as a child's guardian the admin still sees the line in the child's activity
    expect((await childActivity(rw.admin, kid.childId)).map((i) => i.action)).toContain(
      "registration.team_put_on",
    );
  });

  it("[Principle V] a guardian removed from the child before the change is not told", async () => {
    const x = await family("rn-removed");
    const detail = (
      await x.priya.get<{ guardians: { guardianshipId: string; adultId: string }[] }>(
        `/v1/children/${x.zoe.childId}`,
      )
    ).body;
    const gid = detail.guardians.find((g) => g.adultId === x.sam.userId)?.guardianshipId;
    expect(
      (await x.priya.post(`/v1/children/${x.zoe.childId}/guardians/${gid}/remove`)).status,
    ).toBeLessThan(300);
    await threeChanges(x);
    expect(await rosterNotices(x.sam)).toEqual([]);
    expect(await rosterNotices(x.priya)).toHaveLength(3);
  });

  it("an unchanged save and a refused save tell no one and write no entry", async () => {
    const x = await family("rn-quiet");
    const navy = x.rw.team[NAVY] as string;
    const put = await setTeamOk(x.rw.admin, x.o, x.s, x.zoe.registrationId, 1, navy);
    const entries = (await teamAudit(w, x.s)).length; // read immediately before the saves under test
    const told = (await rosterNotices(x.priya)).length;
    await setTeamOk(x.rw.admin, x.o, x.s, x.zoe.registrationId, put.version, navy); // unchanged
    expect(
      (await setTeam(x.rw.admin, x.o, x.s, x.zoe.registrationId, put.version - 1, navy)).status,
    ).toBe(409); // stale
    expect(
      (await setTeam(x.rw.admin, x.o, x.s, x.zoe.registrationId, put.version, crypto.randomUUID()))
        .status,
    ).toBe(410); // unknown team
    expect((await teamAudit(w, x.s)).length).toBe(entries);
    expect((await rosterNotices(x.priya)).length).toBe(told);
  });
});

describe("[FR-015, SC-006] exactly one audit entry per change", () => {
  it("three changes, three entries, with the actor, the child, the season, the division and the team (the team left, for a take-off)", async () => {
    const x = await family("rn-audit");
    await threeChanges(x);
    const rows = await teamAudit(w, x.s);
    expect(rows.map((r) => r.action)).toEqual([
      "registration.team_put_on",
      "registration.team_moved",
      "registration.team_taken_off",
    ]);
    for (const r of rows) {
      expect(r.actor_adult_id).toBe(x.rw.admin.userId);
      expect(r.child_id).toBe(x.zoe.childId);
      expect(r.season_id).toBe(x.s);
      expect(r.division_id).toBe(x.rw.division[D34]);
    }
    expect(rows.map((r) => r.team_id)).toEqual([x.rw.team[NAVY], x.rw.team[GOLD], x.rw.team[GOLD]]);
    const snapshot = (teamId: string, teamName: string | null) => ({
      teamId: teamName === null ? null : teamId,
      teamName,
      divisionId: x.rw.division[D34],
      divisionName: D34,
      seasonName: "Fall 2027",
      orgName: x.rw.org.orgName,
      childFirstName: "Zoe",
      childLastName: "Martinez",
    });
    expect(rows[0]?.before).toEqual({ teamId: null, teamName: null });
    expect(rows[0]?.after).toEqual(snapshot(x.rw.team[NAVY] as string, NAVY));
    expect(rows[1]?.before).toEqual({ teamId: x.rw.team[NAVY], teamName: NAVY });
    expect(rows[1]?.after).toEqual(snapshot(x.rw.team[GOLD] as string, GOLD));
    expect(rows[2]?.before).toEqual({ teamId: x.rw.team[GOLD], teamName: GOLD });
    expect(rows[2]?.after).toEqual(snapshot("", null));
  });

  it("a save of several children writes one entry per child (not one per save)", async () => {
    const x = await family("rn-audit-bulk");
    const second = await enrol(w, x.rw, x.priya, {
      first: "Ava",
      last: "Nguyen",
      grade: "4",
      division: D34,
    });
    const roster = await divisionRoster(x.rw.admin, x.o, x.s, x.rw.division[D34] as string);
    const res = await x.rw.admin.post(
      `/v1/admin/orgs/${x.o}/seasons/${x.s}/teams/${x.rw.team[NAVY]}/players`,
      {
        items: currentItems(roster, [x.zoe.registrationId, second.registrationId]),
      },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = await teamAudit(w, x.s);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.child_id).sort()).toEqual([x.zoe.childId, second.childId].sort());
    expect(
      (await rosterNotices(x.priya)).filter((n) => n.params.childFirstName === "Zoe"),
    ).toHaveLength(1);
    expect(
      (await rosterNotices(x.priya)).filter((n) => n.params.childFirstName === "Ava"),
    ).toHaveLength(1);
  });
});

describe("[FR-015, US1-AS3, US4-AS2] the org's line and the child's line", () => {
  it("org activity reads 'You put Zoe Martinez on 3rd-4th Navy' for the actor and 'Name put ...' for another admin; the same three for moved and taken off", async () => {
    const x = await family("rn-org");
    await threeChanges(x);
    const mine = (await orgActivityRaw(x.rw.admin, x.o)).filter((i) =>
      i.action.startsWith("registration.team_"),
    );
    expect(mine.map((i) => i.action)).toEqual([
      "registration.team_taken_off",
      "registration.team_moved",
      "registration.team_put_on",
    ]);
    expect(mine.map((i) => orgActivitySentence(i as never))).toEqual([
      `You took Zoe Martinez off ${GOLD}`,
      `You moved Zoe Martinez from ${NAVY} to ${GOLD}`,
      `You put Zoe Martinez on ${NAVY}`,
    ]);
    const theirs = (await orgActivityRaw(x.ida, x.o)).filter((i) =>
      i.action.startsWith("registration.team_"),
    );
    const name = `${x.rw.admin.firstName} ${x.rw.admin.lastName}`;
    expect(theirs.map((i) => orgActivitySentence(i as never))).toEqual([
      `${name} took Zoe Martinez off ${GOLD}`,
      `${name} moved Zoe Martinez from ${NAVY} to ${GOLD}`,
      `${name} put Zoe Martinez on ${NAVY}`,
    ]);
    // the new fields are on the item, null where the action does not use them
    expect(mine[2]?.registration).toMatchObject({ teamName: NAVY, fromTeamName: null });
    expect(mine[1]?.registration).toMatchObject({ teamName: GOLD, fromTeamName: NAVY });
    expect(mine[0]?.registration).toMatchObject({ teamName: GOLD, fromTeamName: null });
  });

  it("the child's activity (a guardian reads it) says '<Org> put Zoe on ... for Fall 2027' without the final period, and never names the admin", async () => {
    const x = await family("rn-child");
    await threeChanges(x);
    const items = (await childActivity(x.sam, x.zoe.childId)).filter((i) =>
      i.action.startsWith("registration.team_"),
    );
    expect(items.map((i) => i.action)).toEqual([
      "registration.team_taken_off",
      "registration.team_moved",
      "registration.team_put_on",
    ]);
    const org = x.rw.org.orgName;
    expect(items.map((i) => activityLines(i as never, { childName: "Zoe" }))).toEqual([
      [`${org} took Zoe off ${GOLD} for Fall 2027`],
      [`${org} moved Zoe from ${NAVY} to ${GOLD} for Fall 2027`],
      [`${org} put Zoe on ${NAVY} for Fall 2027`],
    ]);
    for (const i of items) expect(i.actor).toEqual({ kind: "org", name: org });
    expect(JSON.stringify(items)).not.toContain(x.rw.admin.firstName);
    expect(items[2]?.registration).toMatchObject({ teamName: NAVY, fromTeamName: null });
  });

  it("009's own registration lines carry teamName and fromTeamName as null, not missing", async () => {
    const x = await family("rn-009");
    const child = (await childActivity(x.priya, x.zoe.childId)).find(
      (i) => i.action === "registration.created",
    );
    expect(child?.registration).toMatchObject({ teamName: null, fromTeamName: null });
    const org = (await orgActivityRaw(x.rw.admin, x.o)).find(
      (i) => i.action === "registration.created",
    );
    expect(org?.registration).toMatchObject({ teamName: null, fromTeamName: null });
  });
});

describe("[FR-016] push: in-app plus push, and the push names no one", () => {
  it("a guardian with a registered phone gets one generic message per change; no child, org or team name anywhere in it", async () => {
    const x = await family("rn-push");
    await registerGuardianPhone(x.sam);
    await registerGuardianPhone(x.luis); // a coach's phone: still nothing
    await threeChanges(x);
    w.push.clear();
    await w.runDispatcher();
    const toSam = w.push.messages.filter((m) => m.to === x.sam.pushToken);
    expect(toSam, "one push for each of the three changes").toHaveLength(3);
    for (const m of toSam) {
      expect(PushMessage.safeParse(m).success).toBe(true);
      expect(m.body).toBe(PUSH_BODY);
    }
    const text = JSON.stringify(toSam);
    for (const banned of ["Zoe", "Martinez", x.rw.org.orgName, NAVY, GOLD, x.zoe.childId])
      expect(text).not.toContain(banned);
    expect(w.push.messages.filter((m) => m.to === x.luis.pushToken)).toEqual([]);
  });
});
