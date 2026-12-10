// areas: seasons
/**
 * SC-004 / FR-012 / FR-013: every season and division change produces exactly one audit entry and exactly one line in the
 * org's activity, worded as in contracts/api.md "Wording", and NO notice and NO push (setup edits are not pushed).
 * Table-driven over the eight actions (several wordings each). Tests-first: the routes and migrations 24-29 do not exist.
 *
 * Scene (per event, so counts are isolated): an org with two MFA-checked admins, the actor `a` and the reader `b`, both
 * with a push-registered phone and the admin-notices consent, so a stray notice or push would show. The activity is read
 * as `b`, so the actor's name appears in full (as `a` it would read "You"). The expected sentences are spelled out below
 * from the contract table, and also rendered by `orgActivitySentence` from the item the API returned, so the item shape and
 * the wording cannot drift apart.
 */

import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  addDivision,
  addHcyflDivisions,
  createSeason,
  divisionIdOf,
  newAdminOrg,
  noticeKinds,
  orgActivityItems,
  orgAuditCount,
  registerAdminPhone,
  seasonDetail,
  updateSeasonAs,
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
  const { org, admin: a } = await newAdminOrg(w, `ev4-a-${tag}`);
  const b = await w.signIn(`ev4-b-${tag}`);
  await addCoAdminWithMfa(a, org.orgId, b);
  await registerAdminPhone(a);
  await registerAdminPhone(b);
  return { orgId: org.orgId, a, b };
}

const sUrl = (orgId: string, seasonId: string) => `/v1/admin/orgs/${orgId}/seasons/${seasonId}`;
const dUrl = (orgId: string, seasonId: string, divisionId: string) =>
  `${sUrl(orgId, seasonId)}/divisions/${divisionId}`;
const ok = (res: { status: number; body: unknown }, status = 200) =>
  expect(res.status, JSON.stringify(res.body)).toBe(status);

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
    name: "season created (empty)",
    run: async (s) => void (await createSeason(s.a, s.orgId, { name: "Fall 2027" })),
    action: "season.created",
    sentence: (who) => `${who} created Fall 2027`,
  },
  {
    name: "season created by copying 4 divisions",
    prepare: async (s) => {
      const src = await createSeason(s.a, s.orgId, { name: "Fall 2027" });
      await addHcyflDivisions(s.a, s.orgId, src.id);
      return { src: src.id };
    },
    run: async (s, p) =>
      void (await createSeason(s.a, s.orgId, {
        name: "Fall 2028",
        copyFromSeasonId: p.src as string,
      })),
    action: "season.created",
    sentence: (who) => `${who} created Fall 2028 (copied 4 divisions from Fall 2027)`,
  },
  {
    name: "season created by copying 1 division",
    prepare: async (s) => {
      const src = await createSeason(s.a, s.orgId, { name: "Fall 2027" });
      await addDivision(s.a, s.orgId, src.id, { name: "7th" });
      return { src: src.id };
    },
    run: async (s, p) =>
      void (await createSeason(s.a, s.orgId, {
        name: "Fall 2028",
        copyFromSeasonId: p.src as string,
      })),
    action: "season.created",
    sentence: (who) => `${who} created Fall 2028 (copied 1 division from Fall 2027)`,
  },
  {
    name: "season renamed",
    prepare: async (s) => ({ id: (await createSeason(s.a, s.orgId, { name: "Fall 2027" })).id }),
    run: async (s, p) =>
      void (await updateSeasonAs(s.a, s.orgId, p.id as string, { name: "Fall 2027 Tackle" })),
    action: "season.updated",
    sentence: (who) => `${who} renamed Fall 2027 to Fall 2027 Tackle`,
  },
  {
    name: "season end date changed",
    prepare: async (s) => ({ id: (await createSeason(s.a, s.orgId, { name: "Fall 2027" })).id }),
    run: async (s, p) =>
      void (await updateSeasonAs(s.a, s.orgId, p.id as string, { endDate: "2027-11-21" })),
    action: "season.updated",
    sentence: (who) => `${who} changed Fall 2027's end date from Nov 14, 2027 to Nov 21, 2027`,
  },
  {
    name: "season sport changed (values by label)",
    prepare: async (s) => ({ id: (await createSeason(s.a, s.orgId, { name: "Fall 2027" })).id }),
    run: async (s, p) =>
      void (await updateSeasonAs(s.a, s.orgId, p.id as string, { sport: "flag_football" })),
    action: "season.updated",
    sentence: (who) => `${who} changed Fall 2027's sport from Tackle football to Flag football`,
  },
  {
    name: "season start and end date changed together",
    prepare: async (s) => ({ id: (await createSeason(s.a, s.orgId, { name: "Fall 2027" })).id }),
    run: async (s, p) =>
      void (await updateSeasonAs(s.a, s.orgId, p.id as string, {
        startDate: "2027-08-10",
        endDate: "2027-11-21",
      })),
    action: "season.updated",
    sentence: (who) => `${who} changed Fall 2027's start date and end date`,
  },
  {
    name: "season archived",
    prepare: async (s) => ({ id: (await createSeason(s.a, s.orgId, { name: "Fall 2026" })).id }),
    run: async (s, p) =>
      ok(await s.a.post(`${sUrl(s.orgId, p.id as string)}/archive`, { expectedVersion: 1 })),
    action: "season.archived",
    sentence: (who) => `${who} archived Fall 2026`,
  },
  {
    name: "season restored",
    prepare: async (s) => {
      const id = (await createSeason(s.a, s.orgId, { name: "Fall 2026" })).id;
      ok(await s.a.post(`${sUrl(s.orgId, id)}/archive`, { expectedVersion: 1 }));
      return { id };
    },
    run: async (s, p) =>
      ok(await s.a.post(`${sUrl(s.orgId, p.id as string)}/restore`, { expectedVersion: 2 })),
    action: "season.restored",
    sentence: (who) => `${who} restored Fall 2026`,
  },
  {
    name: "season deleted",
    prepare: async (s) => ({
      id: (await createSeason(s.a, s.orgId, { name: "Spring 2027 Flag" })).id,
    }),
    run: async (s, p) =>
      ok(await s.a.post(`${sUrl(s.orgId, p.id as string)}/delete`, { expectedVersion: 1 }), 204),
    action: "season.deleted",
    sentence: (who) => `${who} deleted Spring 2027 Flag`,
  },
  {
    name: "division added",
    prepare: async (s) => ({ id: (await createSeason(s.a, s.orgId, { name: "Fall 2027" })).id }),
    run: async (s, p) =>
      void (await addDivision(s.a, s.orgId, p.id as string, {
        name: "3rd–4th",
        basis: "grade",
        rangeFrom: 3,
        rangeTo: 4,
        weightLimitLb: 100,
      })),
    action: "division.added",
    sentence: (who) => `${who} added 3rd–4th to Fall 2027`,
  },
  ...(
    [
      [
        "division weight limit 120 -> 125",
        { weightLimitLb: 125 },
        (who: string) => `${who} changed 5th's weight limit from 120 to 125 lb (Fall 2028)`,
      ],
      [
        "division weight limit none -> 125",
        { weightLimitLb: 125 },
        (who: string) => `${who} changed 5th's weight limit from no limit to 125 lb (Fall 2028)`,
        { weightLimitLb: null },
      ],
      [
        "division weight limit 120 -> none",
        { weightLimitLb: null },
        (who: string) => `${who} changed 5th's weight limit from 120 lb to no limit (Fall 2028)`,
      ],
      [
        "division range 3-4 -> 3-5",
        { basis: "grade", rangeFrom: 3, rangeTo: 5 },
        (who: string) => `${who} changed 5th's grades from Grades 3–4 to Grades 3–5 (Fall 2028)`,
        { basis: "grade", rangeFrom: 3, rangeTo: 4 },
      ],
      [
        "division renamed",
        { name: "5th Grade" },
        (who: string) => `${who} renamed 5th to 5th Grade (Fall 2028)`,
      ],
      [
        "division name and weight limit together",
        { name: "5th Grade", weightLimitLb: 125 },
        (who: string) => `${who} changed 5th Grade's name and weight limit (Fall 2028)`,
      ],
    ] as [string, Record<string, unknown>, (who: string) => string, Record<string, unknown>?][]
  ).map(
    ([name, patch, sentence, initial]): Event => ({
      name,
      prepare: async (s) => {
        const season = await createSeason(s.a, s.orgId, { name: "Fall 2028" });
        const page = await addDivision(s.a, s.orgId, season.id, {
          name: "5th",
          basis: "grade",
          rangeFrom: 5,
          rangeTo: 5,
          weightLimitLb: 120,
          ...initial,
        });
        // the range case edits a division that starts as 3-4; its name is the same "5th" in every case
        return { season: season.id, division: divisionIdOf(page, "5th") };
      },
      run: async (s, p) =>
        ok(
          await s.a.patch(dUrl(s.orgId, p.season as string, p.division as string), {
            ...patch,
            expectedVersion: 1,
          }),
        ),
      action: "division.updated",
      sentence,
    }),
  ),
  {
    name: "division removed",
    prepare: async (s) => {
      const season = await createSeason(s.a, s.orgId, { name: "Fall 2027" });
      const page = await addDivision(s.a, s.orgId, season.id, {
        name: "5th",
        rangeFrom: 5,
        rangeTo: 5,
      });
      return { season: season.id, division: divisionIdOf(page, "5th") };
    },
    run: async (s, p) =>
      ok(
        await s.a.post(`${dUrl(s.orgId, p.season as string, p.division as string)}/remove`, {
          expectedVersion: 1,
        }),
      ),
    action: "division.removed",
    sentence: (who) => `${who} removed 5th from Fall 2027`,
  },
];

describe("[SC-004, FR-012, FR-013] one audit entry, one activity line, no notice, no push", () => {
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
      const itemsBefore = (await orgActivityItems(s.b, s.orgId)).length;
      const noticesBefore = [await noticeKinds(s.a), await noticeKinds(s.b)];

      await ev.run(s, prep);

      expect(await orgAuditCount(w, s.orgId), "exactly one new audit entry").toBe(auditBefore + 1);
      expect(await orgAuditCount(w, s.orgId, ev.action)).toBe(actionBefore + 1);
      const items = await orgActivityItems(s.b, s.orgId);
      expect(items, "exactly one new activity item").toHaveLength(itemsBefore + 1);
      const newest = items[0];
      expect(newest?.action).toBe(ev.action);
      const who = `${s.a.firstName} ${s.a.lastName}`;
      expect(newest?.actor).toEqual({ kind: "adult", name: who, isMe: false });
      const expected = ev.sentence(who);
      expect(orgActivitySentence(newest as never)).toBe(expected);

      // FR-013: not pushed and not sent to the Activity tab as notices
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
    90_000,
  );
});

describe("[SC-004] events that must NOT write: reads, validation failures and conflicts", () => {
  it("GETs, a 422, a 409 name_taken and a stale-version 409 add no audit entry and no activity item", async () => {
    const s = await scene("quiet");
    const one = await createSeason(s.a, s.orgId, { name: "Fall 2027" });
    const two = await createSeason(s.a, s.orgId, { name: "Fall 2028" });
    await addDivision(s.a, s.orgId, one.id, { name: "5th" });
    const auditBefore = await orgAuditCount(w, s.orgId);
    const itemsBefore = (await orgActivityItems(s.b, s.orgId)).length;

    await s.a.get(sUrl(s.orgId, one.id));
    await s.a.get(`/v1/admin/orgs/${s.orgId}/seasons/archived`);
    await s.a.get(`/v1/admin/orgs/${s.orgId}/seasons/copy-sources`);
    await s.a.post(`/v1/admin/orgs/${s.orgId}/seasons`, { name: "" });
    await s.a.patch(sUrl(s.orgId, two.id), { name: "fall 2027", expectedVersion: 1 }); // name_taken
    await updateSeasonAs(s.b, s.orgId, one.id, { endDate: "2027-11-21" }); // one legitimate change by b
    await s.a.patch(sUrl(s.orgId, one.id), { endDate: "2027-12-01", expectedVersion: 1 }); // stale
    await s.a.post(`${sUrl(s.orgId, two.id)}/delete`, { expectedVersion: 99 }); // stale

    expect(await orgAuditCount(w, s.orgId)).toBe(auditBefore + 1);
    expect((await orgActivityItems(s.b, s.orgId)).length).toBe(itemsBefore + 1);
    expect((await seasonDetail(s.a, s.orgId, two.id)).name).toBe("Fall 2028");
  }, 90_000);
});
