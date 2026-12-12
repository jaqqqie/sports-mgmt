// areas: schedules, home
/**
 * [015 T003; FR-007, SC-002, Principle I, II; US1, US2; contracts/api.md `GET /v1/family/events`, research R4]
 * The family read: one list of the not-ended events of every team the caller's children are on, paged by (starts_at, id).
 *
 * World (two orgs, A and B, each built by `scheduleWorld`):
 *   gia: guardian of Ava (Navy in A and Navy in B: one child, two orgs) and Ben (Gold in A) = THREE teams in TWO orgs. Events: A.Navy 5 (one cancelled, one
 *        changed, one today or tomorrow by `soonSlot`), A.Gold 2, B.Navy 2 (one on the same date and time as an A.Navy practice: the order inside a tie is the id).
 *   sib: guardian of Zed and Abe, both on A.White (2 events): one row per event, both names, sorted by name (Zed was enrolled first).
 *   hank: guardian of Hal on B.Gold (1 event): another family, another team, in an org gia's child is also in.
 *   none: no child. kay: a child registered but on no team.
 * The expected list is NOT taken from the new read: it is the union of today's per-child, per-team upcoming lists
 * (`GET /v1/children/{id}/schedules`, then `GET /v1/children/{id}/teams/{teamId}/schedule`), deduplicated by event id and ordered by start, then id (SC-002).
 * Paging with microseconds (011's lesson, cursor-micros.test.ts): a second world has four events whose `starts_at` are the same second and the same millisecond with
 * distinct microseconds (and two with exactly the same value), set directly (the derive trigger is switched off for the update only).
 * `FamilyEventsResponse` does not exist until stage 5 (T010): until then this file fails on that missing export, and is excluded from the run (T007).
 *
 * Seed for the quickstart (step 3): run this file with `PRINT_FAMILY_EVENTS_SEED=1`; the guardian's e-mail is printed as `family-events seed guardian: <email>`.
 */
import { randomUUID } from "node:crypto";
import { FamilyEventsResponse, type ScheduleEvent } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type FamilyEventsWorld, seedFamilyEvents } from "./_family-events-util.js";
import type { Actor, World } from "./_harness.js";
import { enrol, errorOf, GOLD, NAVY, putOn, WHITE } from "./_roster-util.js";
import {
  addOk,
  adminScope,
  childSchedulesOk,
  childScope,
  D34,
  practiceBody,
  scheduleOk,
  scheduleWorld,
} from "./_schedule-util.js";
import { parsed, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  // never leave the derive trigger off, whatever happened in the micro-paging block
  await w.sql("alter table app.team_event enable trigger team_event_derive");
  await w.close();
});

const familyEvents = (actor: Actor, query: Record<string, string | number | undefined> = {}) =>
  actor.get("/v1/family/events", { query });
const feedOk = async (actor: Actor, query: Record<string, string | number | undefined> = {}) =>
  parsed(await familyEvents(actor, query), 200, FamilyEventsResponse);

// --- the expected list: today's per-child, per-team reads, unioned (SC-002) --------------------------------------------------------------

interface Expected {
  event: ScheduleEvent;
  teamId: string;
  teamName: string;
  orgToday: string;
  children: string[];
}
async function unionOfToday(
  actor: Actor,
  kids: readonly { childId: string; name: string }[],
): Promise<Expected[]> {
  const byEvent = new Map<string, Expected>();
  for (const kid of kids) {
    const next = await childSchedulesOk(actor, kid.childId);
    for (const item of next.items) {
      const sched = await scheduleOk(actor, childScope(kid.childId, item.team.id));
      for (const event of sched.upcoming) {
        const seen = byEvent.get(event.id);
        if (seen === undefined) {
          byEvent.set(event.id, {
            event,
            teamId: item.team.id,
            teamName: item.team.name,
            orgToday: sched.today,
            children: [kid.name],
          });
        } else {
          seen.children.push(kid.name);
        }
      }
    }
  }
  const out = [...byEvent.values()];
  for (const e of out) e.children.sort();
  // by start (date, then time: one time zone), then id: the spec's order, not the order the reads were made in
  out.sort(
    (x, y) =>
      x.event.date.localeCompare(y.event.date) ||
      x.event.startTime.localeCompare(y.event.startTime) ||
      (x.event.id < y.event.id ? -1 : x.event.id > y.event.id ? 1 : 0),
  );
  return out;
}
const strip = (
  item: {
    team: unknown;
    orgToday: unknown;
    children: unknown;
    startsAt?: unknown;
    endsAt?: unknown;
  } & ScheduleEvent,
): ScheduleEvent => {
  const { team: _t, orgToday: _o, children: _c, startsAt: _s, endsAt: _e, ...event } = item;
  return event;
};
/** every page of a feed at `limit`, followed by nextCursor until null */
async function allPages(actor: Actor, limit: number, max = 60) {
  const pages: Awaited<ReturnType<typeof feedOk>>[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < max; i++) {
    const page = await feedOk(actor, { limit, ...(cursor === undefined ? {} : { cursor }) });
    pages.push(page);
    if (page.nextCursor === null) return pages;
    cursor = page.nextCursor;
  }
  throw new Error(`more than ${max} pages`);
}

// --- the tests ----------------------------------------------------------------------------------------------------------------------

let fw: FamilyEventsWorld;
beforeAll(async () => {
  fw = await seedFamilyEvents(w, "fe");
}, 300_000);

describe("[FR-007] the contract", () => {
  it("FamilyEventsResponse is exported by @sm/contracts (contracts/api.md; T010)", () => {
    expect(
      FamilyEventsResponse,
      "FamilyEventsResponse is not exported from @sm/contracts",
    ).toBeDefined();
  });

  it("[auth] a request with no bearer token is refused 401, not served", async () => {
    const res = await fw.gia.get("/v1/family/events", { token: null });
    expect(res.status, JSON.stringify(res.body)).toBe(401);
  });
});

describe("[017 FR-008] each row carries its start and end instants, computed on the server", () => {
  it("startsAt and endsAt equal the stored instants of the event (the org's wall times in its zone), in UTC ISO form", async () => {
    const feed = await feedOk(fw.gia, { limit: 100 });
    expect(feed.items.length).toBeGreaterThan(0);
    for (const item of feed.items) {
      const [row] = await w.sql<{ starts_at: Date; ends_at: Date; wall_end: Date }>(
        `select starts_at, ends_at,
                ((event_date + end_time) at time zone 'America/Chicago') as wall_end
           from app.team_event where id = $1`,
        [item.id],
      );
      if (!row) throw new Error(`no stored event ${item.id}`);
      expect(item.startsAt).toBe(new Date(row.starts_at).toISOString());
      expect(item.endsAt).toBe(new Date(row.ends_at).toISOString());
      expect(item.endsAt).toBe(new Date(row.wall_end).toISOString());
      expect(Date.parse(item.endsAt) - Date.parse(item.startsAt)).toBeGreaterThan(0);
    }
  });
});

describe("[SC-002] the list is the union of today's per-child, per-team upcoming lists", () => {
  it("gia (Ava on Navy in A and in B, Ben on Gold in A): the same events, in start then id order, none twice; items stripped of the new fields equal today's events", async () => {
    const expected = await unionOfToday(fw.gia, [
      { childId: fw.ava.childId, name: "Ava" },
      { childId: fw.ben.childId, name: "Ben" },
    ]);
    // the premise: three teams, two orgs, and all of A.Navy 5 + A.Gold 2 + B.Navy 2 = 9
    expect(new Set(expected.map((e) => e.teamId)).size, "three teams").toBe(3);
    expect(expected).toHaveLength(9);
    const feed = await feedOk(fw.gia, { limit: 100 });
    expect(feed.nextCursor).toBeNull();
    expect(feed.items.map((i) => i.id)).toEqual(expected.map((e) => e.event.id));
    expect(feed.items.map(strip)).toEqual(expected.map((e) => e.event));
  });

  it("each row names its team, its org's today (from today's own schedule read) and the caller's own children on that team", async () => {
    const expected = await unionOfToday(fw.gia, [
      { childId: fw.ava.childId, name: "Ava" },
      { childId: fw.ben.childId, name: "Ben" },
    ]);
    const feed = await feedOk(fw.gia, { limit: 100 });
    expect(
      feed.items.map((i) => ({
        team: i.team,
        orgToday: i.orgToday,
        children: i.children.map((c) => c.name),
      })),
    ).toEqual(
      expected.map((e) => ({
        team: { id: e.teamId, name: e.teamName },
        orgToday: e.orgToday,
        children: e.children,
      })),
    );
    // Ava is on Navy in both orgs: her row of each org's Navy lists her once; Ben is only on Gold
    const byId = new Map(feed.items.map((i) => [i.id, i]));
    expect(
      (byId.get(fw.ev["navy-p2"] as string) as { children: { id: string }[] }).children.map(
        (c) => c.id,
      ),
    ).toEqual([fw.ava.childId]);
    expect(
      (byId.get(fw.ev["gold-game"] as string) as { children: { id: string }[] }).children.map(
        (c) => c.id,
      ),
    ).toEqual([fw.ben.childId]);
  });

  it("a cancelled event and a changed event that have not ended are in the list, labelled as the per-team read has them", async () => {
    const feed = await feedOk(fw.gia, { limit: 100 });
    const byId = new Map(feed.items.map((i) => [i.id, i]));
    expect(byId.get(fw.ev["navy-p4"] as string)?.cancelled).toMatchObject({ reason: "lightning" });
    expect(byId.get(fw.ev["gold-p5"] as string)?.changed).not.toBeNull();
  });

  it("two events at the same start in two orgs (A.Navy's and B.Navy's practice two days out) are both there, in id order", async () => {
    const feed = await feedOk(fw.gia, { limit: 100 });
    const ids = feed.items.map((i) => i.id);
    const pair = [fw.ev["navy-p2"] as string, fw.ev["bnavy-p2"] as string];
    const at = pair.map((p) => ids.indexOf(p));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(pair.slice().sort()).toEqual([...pair].sort((x, y) => ids.indexOf(x) - ids.indexOf(y)));
  });

  it("siblings on one team give ONE row per event with both names, sorted by name (Zed was enrolled first, Abe sorts first)", async () => {
    const expected = await unionOfToday(fw.sib, [
      { childId: fw.zed.childId, name: "Zed" },
      { childId: fw.abe.childId, name: "Abe" },
    ]);
    expect(expected).toHaveLength(2);
    const feed = await feedOk(fw.sib, { limit: 100 });
    expect(feed.items.map((i) => i.id)).toEqual(expected.map((e) => e.event.id));
    for (const item of feed.items) expect(item.children.map((c) => c.name)).toEqual(["Abe", "Zed"]);
  });
});

describe("[Principle I] one family never sees another's events", () => {
  it("hank (Hal on B.Gold) gets exactly B.Gold's event: none of gia's three teams, none of the other org's other teams", async () => {
    const expected = await unionOfToday(fw.hank, [{ childId: fw.hal.childId, name: "Hal" }]);
    const feed = await feedOk(fw.hank, { limit: 100 });
    expect(feed.items.map((i) => i.id)).toEqual(expected.map((e) => e.event.id));
    expect(feed.items.map((i) => i.id)).toEqual([fw.ev["bgold-p3"]]);
  });

  it("gia gets none of hank's, sib's or anyone else's events; sib gets none of gia's", async () => {
    const gia = (await feedOk(fw.gia, { limit: 100 })).items.map((i) => i.id);
    expect(gia).not.toContain(fw.ev["bgold-p3"]);
    expect(gia).not.toContain(fw.ev["white-p2"]);
    expect(gia).not.toContain(fw.ev["white-p6"]);
    const sib = (await feedOk(fw.sib, { limit: 100 })).items.map((i) => i.id);
    for (const id of gia) expect(sib).not.toContain(id);
  });

  it("a child's name never reaches another family: sib's rows name only Zed and Abe; hank's only Hal", async () => {
    const text = (feed: unknown) => JSON.stringify(feed);
    expect(text(await feedOk(fw.hank, { limit: 100 }))).not.toMatch(/Ava|Ben|Zed|Abe/);
    expect(text(await feedOk(fw.sib, { limit: 100 }))).not.toMatch(/Ava|Ben|Hal\b/);
  });
});

describe("[FR-007] nothing to show", () => {
  it("an adult with no child gets { items: [], nextCursor: null }", async () => {
    const res = await familyEvents(fw.none);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
    expect(FamilyEventsResponse.safeParse(res.body).success).toBe(true);
  });

  it("a child registered but on no team gives the same empty list", async () => {
    const res = await familyEvents(fw.kay);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });
});

describe("[FR-007] paging", () => {
  it("limit 1 over gia's 9 events: nine pages, each of one item, chained by nextCursor, the one full list, none repeated, none missing; the last nextCursor is null", async () => {
    const full = (await feedOk(fw.gia, { limit: 100 })).items.map((i) => i.id);
    expect(full).toHaveLength(9);
    const pages = await allPages(fw.gia, 1);
    expect(pages.every((p) => p.items.length === 1)).toBe(true);
    expect(pages).toHaveLength(9);
    expect(pages.map((p) => (p.items[0] as { id: string }).id)).toEqual(full);
    expect(pages.slice(0, -1).every((p) => p.nextCursor !== null)).toBe(true);
    expect((pages.at(-1) as { nextCursor: string | null }).nextCursor).toBeNull();
  });

  it("limit 4 gives the same list in 3 pages (4 + 4 + 1)", async () => {
    const full = (await feedOk(fw.gia, { limit: 100 })).items.map((i) => i.id);
    const pages = await allPages(fw.gia, 4);
    expect(pages.map((p) => p.items.length)).toEqual([4, 4, 1]);
    expect(pages.flatMap((p) => p.items.map((i) => i.id))).toEqual(full);
  });

  it("with no limit the default page holds up to 50 and parses (9 events: one page, no cursor)", async () => {
    const feed = await feedOk(fw.gia);
    expect(feed.items).toHaveLength(9);
    expect(feed.nextCursor).toBeNull();
  });

  it("a page that ends exactly at the last event has nextCursor null (limit 9 on 9 events)", async () => {
    const feed = await feedOk(fw.gia, { limit: 9 });
    expect(feed.items).toHaveLength(9);
    expect(feed.nextCursor).toBeNull();
  });
});

describe("[FR-007] the cursor keeps microseconds (011's lesson)", () => {
  it("four events at one second and one millisecond with distinct microseconds, two of them exactly equal: paged one by one, in (starts_at, id) order, none lost or repeated", async () => {
    const m = await scheduleWorld(w, "fe-m", { teams: [NAVY, GOLD, WHITE] });
    const mum = await w.signIn("fe-mum");
    const kidOf = async (first: string, team: string) => {
      const k = await enrol(w, m, mum, { first, last: "Micro", grade: "3", division: D34 });
      await putOn(m, k.registrationId, team);
    };
    await kidOf("Mia", NAVY);
    await kidOf("Max", GOLD);
    await kidOf("Mo", WHITE);
    const date = shiftIso(m.today, 3);
    const ids: string[] = [];
    for (const team of [NAVY, NAVY, GOLD, WHITE]) {
      const out = await addOk(
        m.admin,
        adminScope(m, m.team[team] as string),
        practiceBody(date, { location: `Field ${ids.length}` }),
      );
      ids.push(out.out.eventIds[0] as string);
    }
    // microsecond offsets inside one second: 100, 500, 500 (an exact tie), 900
    const offsets = [100, 500, 500, 900];
    await w.sql("alter table app.team_event disable trigger team_event_derive");
    try {
      for (const [i, id] of ids.entries()) {
        await w.sql(
          `update app.team_event set starts_at = date_trunc('second', starts_at) + ($2::int * interval '1 microsecond') where id = $1::uuid`,
          [id, offsets[i]],
        );
      }
    } finally {
      await w.sql("alter table app.team_event enable trigger team_event_derive");
    }
    // premise: the fixture has what the test needs (one second, one millisecond, an exact tie)
    const rows = await w.sql<{ id: string; us: string; sec: string }>(
      `select id, to_char(starts_at at time zone 'UTC', 'US') as us, to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') as sec
         from app.team_event where id = any($1::uuid[]) order by starts_at, id`,
      [ids],
    );
    expect(new Set(rows.map((r) => r.sec)).size).toBe(1);
    expect(rows.map((r) => r.us)).toEqual(["000100", "000500", "000500", "000900"]);
    const want = rows.map((r) => r.id);
    expect((want[1] as string) < (want[2] as string), "the tie is ordered by id").toBe(true);

    const full = (await feedOk(mum, { limit: 100 })).items.map((i) => i.id);
    expect(full).toEqual(want);
    for (const limit of [1, 2, 3]) {
      const pages = await allPages(mum, limit);
      expect(
        pages.flatMap((p) => p.items.map((i) => i.id)),
        `limit ${limit}`,
      ).toEqual(want);
    }
    expect((await allPages(mum, 1)).map((p) => p.items.length)).toEqual([1, 1, 1, 1]);
  });
});

describe("[FR-007] input refused", () => {
  it("a cursor that is not one is 422 validation_failed with fields.cursor invalid_cursor (the project's code for a bad cursor; as the chat and notice cursors)", async () => {
    for (const bad of [
      "not-a-cursor",
      "AAAAAAAA",
      Buffer.from(JSON.stringify({ t: "2026-01-01T00:00:00Z", id: randomUUID() })).toString(
        "base64url",
      ), // no microseconds
      Buffer.from(JSON.stringify({ t: "2026-01-01T00:00:00.000100Z", id: "nope" })).toString(
        "base64url",
      ),
    ]) {
      const res = await familyEvents(fw.gia, { cursor: bad });
      expect(res.status, bad).toBe(422);
      expect(errorOf(res).code, bad).toBe("validation_failed");
      expect(errorOf(res).fields?.cursor, bad).toBe("invalid_cursor");
    }
  });

  it("a limit of 0, 101 or a word is refused 422 (1 to 100)", async () => {
    for (const limit of ["0", "101", "many"]) {
      const res = await familyEvents(fw.gia, { limit });
      expect(res.status, limit).toBe(422);
      expect(errorOf(res).code, limit).toBe("validation_failed");
    }
  });
});
