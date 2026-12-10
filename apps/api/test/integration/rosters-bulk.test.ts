// areas: rosters
/**
 * [FR-003, US1-AS3, US1-AS4, US1-AS6] Add players is all or nothing: one bad row anywhere (stale, ended, wrong division, unknown, another org's) leaves
 * the whole save unwritten (no spot, no audit entry, no notice, no version change); a good save reports what it did per row (`result`), writes one entry per
 * changed row and none for unchanged ones. Data-model §3.2 (`add_registrations_to_team`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { registrationUrl } from "./_registration-util.js";
import {
  type AddItem,
  addPlayers,
  addPlayersOk,
  currentItems,
  D34,
  divisionRoster,
  enrol,
  GOLD,
  NAVY,
  putOn,
  rosterNotices,
  rosterWorld,
  seasonAudit,
  teamAudit,
} from "./_roster-util.js";
import { expectError } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

/** `n` children of 3rd-4th with no team, spread over four guardians (the per-actor request limit), and a coach-less Navy, Gold and White. */
async function bulkWorld(tag: string, n: number) {
  const rw = await rosterWorld(w, tag);
  const guardians = await Promise.all([0, 1, 2, 3].map((i) => w.signIn(`${tag}-g${i}`)));
  const kids: { registrationId: string; childId: string; guardian: Actor }[] = [];
  for (let i = 0; i < n; i++) {
    const g = guardians[i % guardians.length] as Actor;
    const k = await enrol(w, rw, g, {
      first: `Kid${String.fromCharCode(65 + (i % 26))}${i}`,
      last: `Bulk${String(i).padStart(3, "0")}`,
      grade: i % 2 === 0 ? "3" : "4",
      division: D34,
    });
    kids.push({ ...k, guardian: g });
  }
  const o = rw.org.orgId;
  const s = rw.seasonId;
  const roster = () => divisionRoster(rw.admin, o, s, rw.division[D34] as string);
  return { rw, o, s, kids, guardians, roster };
}

/** What a save must not have changed: every row's team and version, the audit count, every guardian's roster-notice count. */
async function fingerprint(x: Awaited<ReturnType<typeof bulkWorld>>) {
  const r = await x.roster();
  return {
    rows: r.players.map((p) => [p.registrationId, p.teamId, p.version]).sort(),
    teams: r.teams.map((t) => [t.id, t.playerCount]).sort(),
    audit: (await seasonAudit(w, x.s)).length,
    notices: await Promise.all(x.guardians.map(async (g) => (await rosterNotices(g)).length)),
  };
}

describe("[FR-003] a bad row anywhere in the save leaves the whole save unwritten", () => {
  it("each kind of bad row, in first, middle and last position: nothing is written", async () => {
    const x = await bulkWorld("rb-nothing", 6);
    const navy = x.rw.team[NAVY] as string;
    const other = await bulkWorld("rb-nothing-other", 1);
    // one child already ended (removed) and one on Gold, for the 'ended' and 'moved' rows
    const ended = x.kids[4] as (typeof x.kids)[number];
    const good = currentItems(
      await x.roster(),
      [0, 1, 2].map((i) => (x.kids[i] as (typeof x.kids)[number]).registrationId),
    );
    const rm = await x.rw.admin.post(`${registrationUrl(x.o, x.s, ended.registrationId)}/remove`, {
      expectedVersion: 1,
    });
    expect(rm.status).toBe(204);
    const bad: [string, AddItem, number, string][] = [
      [
        "stale version",
        {
          registrationId: (x.kids[3] as (typeof x.kids)[number]).registrationId,
          expectedVersion: 99,
        },
        409,
        "edit_conflict",
      ],
      [
        "ended registration (old version)",
        { registrationId: ended.registrationId, expectedVersion: 1 },
        409,
        "edit_conflict",
      ],
      [
        "unknown registration",
        { registrationId: crypto.randomUUID(), expectedVersion: 1 },
        410,
        "gone",
      ],
      [
        "another org's registration",
        {
          registrationId: (other.kids[0] as (typeof other.kids)[number]).registrationId,
          expectedVersion: 1,
        },
        410,
        "gone",
      ],
    ];
    const before = await fingerprint(x);
    for (const [label, row, status, code] of bad) {
      for (const at of [0, 2, 3]) {
        const items = [...good.slice(0, at), row, ...good.slice(at)];
        const res = await addPlayers(x.rw.admin, x.o, x.s, navy, items);
        expectError(res, status, code);
        expect(await fingerprint(x), `${label} at position ${at}`).toEqual(before);
      }
    }
  });

  it("a row of another division: 410 and the rest is not saved (the picker only offers the team's division)", async () => {
    const x = await bulkWorld("rb-otherdiv", 3);
    const fifthKid = await enrol(w, x.rw, x.guardians[0] as Actor, {
      first: "Fifth",
      last: "Grader",
      grade: "5",
      division: "5th",
    });
    const navy = x.rw.team[NAVY] as string;
    const before = await fingerprint(x);
    const items: AddItem[] = [
      ...currentItems(
        await x.roster(),
        x.kids.map((k) => k.registrationId),
      ),
      { registrationId: fifthKid.registrationId, expectedVersion: 1 },
    ];
    expectError(await addPlayers(x.rw.admin, x.o, x.s, navy, items), 410, "gone");
    expect(await fingerprint(x)).toEqual(before);
  });
});

describe("[FR-003, US1-AS3, US1-AS4] what a good save reports and writes", () => {
  it("one save with new, moved and unchanged rows: result {added: 2, moved: 1, unchanged: 1}; one entry per changed row; none for the unchanged one", async () => {
    const x = await bulkWorld("rb-mixed", 5);
    const navy = x.rw.team[NAVY] as string;
    const [a, b, c, d] = x.kids as [
      (typeof x.kids)[number],
      (typeof x.kids)[number],
      (typeof x.kids)[number],
      (typeof x.kids)[number],
    ];
    await putOn(x.rw, c.registrationId, GOLD); // will be moved
    await putOn(x.rw, d.registrationId, NAVY); // already there: unchanged
    const entries = (await teamAudit(w, x.s)).length;
    const items = currentItems(
      await x.roster(),
      [a, b, c, d].map((k) => k.registrationId),
    );
    const out = await addPlayersOk(x.rw.admin, x.o, x.s, navy, items);
    expect(out.result).toEqual({ added: 2, moved: 1, unchanged: 1 });
    expect(
      out.players
        .filter((p) => p.teamId === navy)
        .map((p) => p.registrationId)
        .sort(),
    ).toEqual([a, b, c, d].map((k) => k.registrationId).sort());
    const written = (await teamAudit(w, x.s)).slice(entries);
    expect(written.map((e) => e.action).sort()).toEqual([
      "registration.team_moved",
      "registration.team_put_on",
      "registration.team_put_on",
    ]);
    expect(written.map((e) => e.child_id).sort()).toEqual([a.childId, b.childId, c.childId].sort());
    // the unchanged row kept its version and its spot
    expect(out.players.find((p) => p.registrationId === d.registrationId)?.version).toBe(
      items[3]?.expectedVersion,
    );
  });

  it("the order of the rows in the request does not change the outcome", async () => {
    const x = await bulkWorld("rb-order", 4);
    const navy = x.rw.team[NAVY] as string;
    const ids = x.kids.map((k) => k.registrationId);
    const items = currentItems(await x.roster(), ids);
    const out = await addPlayersOk(x.rw.admin, x.o, x.s, navy, [...items].reverse());
    expect(out.result).toEqual({ added: 4, moved: 0, unchanged: 0 });
    expect(out.players.filter((p) => p.teamId === navy)).toHaveLength(4);
  });

  it("a save of 25 children: all added in one request, one entry and one notice each (the largest save the app makes in practice)", async () => {
    const x = await bulkWorld("rb-25", 25);
    const navy = x.rw.team[NAVY] as string;
    const items = currentItems(
      await x.roster(),
      x.kids.map((k) => k.registrationId),
    );
    const out = await addPlayersOk(x.rw.admin, x.o, x.s, navy, items);
    expect(out.result).toEqual({ added: 25, moved: 0, unchanged: 0 });
    expect(out.teams.find((t) => t.id === navy)?.playerCount).toBe(25);
    expect(out.noTeamCount).toBe(0);
    expect(
      (await teamAudit(w, x.s)).filter((e) => e.action === "registration.team_put_on"),
    ).toHaveLength(25);
    const told = await Promise.all(x.guardians.map(async (g) => (await rosterNotices(g)).length));
    expect(told.reduce((n, k) => n + k, 0)).toBe(25); // one guardian per child, one notice each
  }, 120_000);

  it("an empty division's save of the same rows twice: the second is all 'unchanged' with current versions, and writes nothing", async () => {
    const x = await bulkWorld("rb-twice", 3);
    const navy = x.rw.team[NAVY] as string;
    const ids = x.kids.map((k) => k.registrationId);
    await addPlayersOk(x.rw.admin, x.o, x.s, navy, currentItems(await x.roster(), ids));
    const entries = (await seasonAudit(w, x.s)).length; // read immediately before the second save
    const out = await addPlayersOk(x.rw.admin, x.o, x.s, navy, currentItems(await x.roster(), ids));
    expect(out.result).toEqual({ added: 0, moved: 0, unchanged: 3 });
    expect((await seasonAudit(w, x.s)).length).toBe(entries);
  });
});
