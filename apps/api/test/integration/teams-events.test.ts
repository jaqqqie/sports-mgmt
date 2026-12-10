// areas: teams, seasons
/**
 * [SC-005, FR-010, FR-011] Every team change produces exactly one audit entry and exactly one line in the org's activity,
 * worded as in contracts/api.md "Wording" (spec FR-011 with the full actor name, "Changed after approval" SI-1), and NO
 * notice and NO push. A copy with teams is ONE entry (spec SC-005: "A copy of N divisions and M teams produces one entry").
 * Table-driven over the five events (rename, move and both as separate rows) plus the copy. Tests-first: the team routes
 * and migrations 30-34 do not exist yet.
 *
 * Scene (per event, so counts are isolated): an org with two MFA-checked admins, the actor `a` and the reader `b`, both with
 * a push-registered phone and the admin-notices consent, so a stray notice or push would show. The activity is read as `b`
 * (the actor's full name appears; as `a` it reads "You"). The expected sentences are spelled out from the contract table
 * and also rendered by `orgActivitySentence` from the item the API returned, so item shape and wording cannot drift apart.
 */
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  addDivision,
  addHcyflDivisions,
  addTeam,
  createSeason,
  divisionIdOf,
  expectError,
  newAdminOrg,
  noticeKinds,
  orgActivityItems,
  orgAuditCount,
  registerAdminPhone,
  seasonDetail,
  teamBody,
  teamIdOf,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

interface Scene {
  orgId: string;
  a: Actor;
  b: Actor;
}
async function scene(tag: string): Promise<Scene> {
  const { org, admin: a } = await newAdminOrg(w, `ev5-a-${tag}`);
  const b = await w.signIn(`ev5-b-${tag}`);
  await addCoAdminWithMfa(a, org.orgId, b);
  await registerAdminPhone(a);
  await registerAdminPhone(b);
  return { orgId: org.orgId, a, b };
}

const sUrl = (orgId: string, seasonId: string) => `/v1/admin/orgs/${orgId}/seasons/${seasonId}`;
const tUrl = (orgId: string, seasonId: string, teamId: string) =>
  `${sUrl(orgId, seasonId)}/teams/${teamId}`;
const ok = (res: { status: number; body: unknown }, status = 200) =>
  expect(res.status, JSON.stringify(res.body)).toBe(status);

/** "Fall 2027" with 3rd–4th and 5th, a team "3rd–4th White" in 3rd–4th and "5th Gold" in 5th (all setup, before the counts). */
async function base(s: Scene): Promise<Record<string, string>> {
  const season = await createSeason(s.a, s.orgId, { name: "Fall 2027" });
  await addDivision(s.a, s.orgId, season.id, { name: "3rd–4th", rangeFrom: 3, rangeTo: 4 });
  let page = await addDivision(s.a, s.orgId, season.id, { name: "5th", rangeFrom: 5, rangeTo: 5 });
  const d34 = divisionIdOf(page, "3rd–4th");
  const d5 = divisionIdOf(page, "5th");
  page = await addTeam(s.a, s.orgId, season.id, d34, { name: "3rd–4th White" });
  page = await addTeam(s.a, s.orgId, season.id, d5, { name: "5th Gold" });
  return {
    season: season.id,
    d34,
    d5,
    white: teamIdOf(page, "3rd–4th White"),
    gold: teamIdOf(page, "5th Gold"),
  };
}

interface Event {
  name: string;
  /** setup that must not count towards the event (runs before the counts are taken) */
  prepare?: (s: Scene) => Promise<Record<string, string>>;
  /** the single action under test */
  run: (s: Scene, p: Record<string, string>) => Promise<void>;
  action: string;
  /** sentence for the actor's full name */
  sentence: (who: string) => string;
}

const EVENTS: Event[] = [
  {
    name: "team added",
    prepare: base,
    run: async (s, p) =>
      void (await addTeam(s.a, s.orgId, p.season as string, p.d34 as string, {
        name: "3rd–4th Silver",
      })),
    action: "team.added",
    sentence: (who) => `${who} added 3rd–4th Silver to 3rd–4th (Fall 2027)`,
  },
  {
    name: "team renamed",
    prepare: base,
    run: async (s, p) =>
      ok(
        await s.a.patch(tUrl(s.orgId, p.season as string, p.white as string), {
          name: "5th White",
          expectedVersion: 1,
        }),
      ),
    action: "team.updated",
    sentence: (who) => `${who} renamed 3rd–4th White to 5th White (Fall 2027)`,
  },
  {
    name: "team moved",
    prepare: base,
    run: async (s, p) =>
      ok(
        await s.a.patch(tUrl(s.orgId, p.season as string, p.white as string), {
          divisionId: p.d5,
          expectedVersion: 1,
        }),
      ),
    action: "team.updated",
    sentence: (who) => `${who} moved 3rd–4th White from 3rd–4th to 5th (Fall 2027)`,
  },
  {
    name: "team renamed and moved in one save",
    prepare: base,
    run: async (s, p) =>
      ok(
        await s.a.patch(tUrl(s.orgId, p.season as string, p.white as string), {
          name: "5th White",
          divisionId: p.d5,
          expectedVersion: 1,
        }),
      ),
    action: "team.updated",
    sentence: (who) =>
      `${who} renamed 3rd–4th White to 5th White and moved it from 3rd–4th to 5th (Fall 2027)`,
  },
  {
    name: "team archived",
    prepare: base,
    run: async (s, p) =>
      ok(
        await s.a.post(`${tUrl(s.orgId, p.season as string, p.gold as string)}/archive`, {
          expectedVersion: 1,
        }),
      ),
    action: "team.archived",
    sentence: (who) => `${who} archived 5th Gold (Fall 2027)`,
  },
  {
    name: "team restored",
    prepare: async (s) => {
      const p = await base(s);
      ok(
        await s.a.post(`${tUrl(s.orgId, p.season as string, p.gold as string)}/archive`, {
          expectedVersion: 1,
        }),
      );
      return p;
    },
    run: async (s, p) =>
      ok(
        await s.a.post(`${tUrl(s.orgId, p.season as string, p.gold as string)}/restore`, {
          expectedVersion: 2,
        }),
      ),
    action: "team.restored",
    sentence: (who) => `${who} restored 5th Gold (Fall 2027)`,
  },
  {
    name: "team deleted",
    prepare: base,
    run: async (s, p) =>
      ok(
        await s.a.post(`${tUrl(s.orgId, p.season as string, p.white as string)}/delete`, {
          expectedVersion: 1,
        }),
      ),
    action: "team.deleted",
    sentence: (who) => `${who} deleted 3rd–4th White (Fall 2027)`,
  },
  {
    name: "season created by copying 4 divisions and 8 teams",
    prepare: async (s) => {
      const src = await createSeason(s.a, s.orgId, { name: "Fall 2027" });
      let page = await addHcyflDivisions(s.a, s.orgId, src.id);
      // 8 active teams: two in each division
      for (const d of ["K-2nd", "3rd-4th", "5th", "6th"])
        for (const n of ["Navy", "Gold"])
          page = await addTeam(s.a, s.orgId, src.id, divisionIdOf(page, d), { name: `${d} ${n}` });
      return { src: src.id };
    },
    run: async (s, p) => void (await createSeasonWithTeams(s, "Fall 2028", p.src as string)),
    action: "season.created",
    sentence: (who) => `${who} created Fall 2028 (copied 4 divisions and 8 teams from Fall 2027)`,
  },
  {
    name: "season created by copying 1 division and 1 team (singular)",
    prepare: async (s) => {
      const src = await createSeason(s.a, s.orgId, { name: "Fall 2027" });
      const page = await addDivision(s.a, s.orgId, src.id, { name: "7th" });
      await addTeam(s.a, s.orgId, src.id, divisionIdOf(page, "7th"), { name: "7th Navy" });
      return { src: src.id };
    },
    run: async (s, p) => void (await createSeasonWithTeams(s, "Fall 2028", p.src as string)),
    action: "season.created",
    sentence: (who) => `${who} created Fall 2028 (copied 1 division and 1 team from Fall 2027)`,
  },
];

async function createSeasonWithTeams(s: Scene, name: string, src: string) {
  return createSeason(s.a, s.orgId, { name, copyFromSeasonId: src, copyTeams: true });
}

describe("[SC-005, FR-010, FR-011] one audit entry, one activity line, no notice, no push", () => {
  it.each(EVENTS.map((e) => [e.name, e] as const))(
    "%s",
    async (_name, ev) => {
      const tag = Math.random().toString(36).slice(2, 7);
      const s = await scene(tag);
      const prep = ev.prepare ? await ev.prepare(s) : {};
      await w.runDispatcher();
      w.push.clear();

      const auditBefore = await orgAuditCount(w, s.orgId);
      const actionBefore = await orgAuditCount(w, s.orgId, ev.action);
      const addedBefore = await orgAuditCount(w, s.orgId, "team.added");
      const itemsBefore = (await orgActivityItems(s.b, s.orgId)).length;
      const noticesBefore = [await noticeKinds(s.a), await noticeKinds(s.b)];

      await ev.run(s, prep);

      expect(await orgAuditCount(w, s.orgId), "exactly one new audit entry").toBe(auditBefore + 1);
      expect(await orgAuditCount(w, s.orgId, ev.action)).toBe(actionBefore + 1);
      if (ev.action === "season.created")
        expect(
          await orgAuditCount(w, s.orgId, "team.added"),
          "a copy writes no per-team entries",
        ).toBe(addedBefore);
      const items = await orgActivityItems(s.b, s.orgId);
      expect(items, "exactly one new activity item").toHaveLength(itemsBefore + 1);
      const newest = items[0];
      expect(newest?.action).toBe(ev.action);
      const who = `${s.a.firstName} ${s.a.lastName}`;
      expect(newest?.actor).toEqual({ kind: "adult", name: who, isMe: false });
      const expected = ev.sentence(who);
      expect(orgActivitySentence(newest as never)).toBe(expected);

      // spec FR-011: not pushed and not sent to the Activity tab as notices
      expect([await noticeKinds(s.a), await noticeKinds(s.b)], "no notice for anyone").toEqual(
        noticesBefore,
      );
      await w.runDispatcher();
      expect(w.push.messages, "no push").toEqual([]);

      // the actor reads the same item as "You"
      const mine = (await orgActivityItems(s.a, s.orgId))[0];
      expect(mine?.actor).toEqual({ kind: "adult", name: who, isMe: true });
      expect(orgActivitySentence(mine as never)).toBe(expected.replace(who, "You"));
    },
    120_000,
  );
});

describe("[SC-005] events that must NOT write: reads, validation failures, conflicts and replays", () => {
  it("GETs, a 422, a name_taken, stale 409s, a restore of an active team, a replay and a no-op PATCH add no audit entry and no activity item", async () => {
    const s = await scene("quiet");
    const p = await base(s);
    const season = p.season as string;
    const auditBefore = await orgAuditCount(w, s.orgId);
    const itemsBefore = (await orgActivityItems(s.b, s.orgId)).length;
    const dup = teamBody({ name: "3rd–4th Replayed" });
    ok(await s.a.post(`${sUrl(s.orgId, season)}/divisions/${p.d34}/teams`, dup), 201); // one legitimate add
    const url = (id: string) => tUrl(s.orgId, season, id);

    await s.a.get(sUrl(s.orgId, season));
    await s.a.get(`/v1/admin/orgs/${s.orgId}/seasons/copy-sources`);
    await s.a.post(`${sUrl(s.orgId, season)}/divisions/${p.d34}/teams`, dup); // replay: 200, nothing
    await s.a.post(`${sUrl(s.orgId, season)}/divisions/${p.d34}/teams`, teamBody({ name: "" })); // 422
    expectError(
      await s.a.post(
        `${sUrl(s.orgId, season)}/divisions/${p.d5}/teams`,
        teamBody({ name: "3RD–4TH WHITE" }),
      ),
      409,
      "name_taken",
    );
    await s.a.patch(url(p.white as string), {
      name: "3rd–4th White",
      divisionId: p.d34,
      expectedVersion: 1,
    }); // no-op
    ok(await s.b.patch(url(p.gold as string), { name: "5th Gold II", expectedVersion: 1 })); // one legitimate change by b
    await s.a.patch(url(p.gold as string), { name: "Stale", expectedVersion: 1 }); // stale: 409
    await s.a.post(`${url(p.gold as string)}/delete`, { expectedVersion: 1 }); // stale: 409
    await s.a.post(`${url(p.white as string)}/restore`, { expectedVersion: 1 }); // 422: not archived
    expect(await orgAuditCount(w, s.orgId)).toBe(auditBefore + 2);
    expect((await orgActivityItems(s.b, s.orgId)).length).toBe(itemsBefore + 2);
    const page = await seasonDetail(s.a, s.orgId, season);
    expect(page.divisions.flatMap((d) => d.teams.map((t) => t.name)).sort()).toEqual(
      ["3rd–4th Replayed", "3rd–4th White", "5th Gold II"].sort(),
    );
  }, 90_000);
});
