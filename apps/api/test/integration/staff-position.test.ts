// areas: staff
/**
 * [US2-3, US2-4, FR-017, FR-022] Changing a coach's position: POST .../teams/:teamId/staff/:assignmentId/position.
 * Tests-first: routes/staff.ts and migrations 36-46 do not exist yet. Contract: contracts/api.md "Staff routes" and
 * "409 edit_conflict on staff routes". World: 3rd-4th Navy with Luis (head) and Kendra (assistant), as the spec.
 */
import { randomUUID } from "node:crypto";
import { SeasonDetail, type TeamStaffEntry } from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  coachUser,
  conflictBody,
  expectError,
  orgActivityItems,
  orgAuditCount,
  parsed,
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

const T34N = "3rd–4th Navy";
const T34G = "3rd–4th Gold";

async function navy(tag: string) {
  const sw = await staffWorld(w, tag);
  const team = sw.team[T34N] as string;
  const luis = await coachUser(w, sw.admin, sw, team, "head", `${tag}-luis`, {
    firstName: "Luis",
    lastName: "Ortega",
  });
  const kendra = await coachUser(w, sw.admin, sw, team, "assistant", `${tag}-kendra`, {
    firstName: "Kendra",
    lastName: "Price",
  });
  const url = (assignmentId: string) =>
    `${teamStaffUrl(sw.org.orgId, sw.seasonId, team)}/${assignmentId}/position`;
  return { sw, team, luis, kendra, url };
}
const member = (entries: TeamStaffEntry[], adultId: string) =>
  entries.find((e) => e.kind === "member" && e.adultId === adultId) as Extract<
    TeamStaffEntry,
    { kind: "member" }
  >;

describe("[US2-4] make Kendra head: a swap in one change", () => {
  it("both positions change in one call, both versions step, one audit entry, one activity line", async () => {
    const { sw, team, luis, kendra, url } = await navy("sp-swap");
    const o = sw.org.orgId;
    const before = await orgAuditCount(w, o);
    const page = parsed(
      await sw.admin.post(url(kendra.assignmentId), {
        expectedVersion: 1,
        position: "head",
        expectedHeadAssignmentId: luis.assignmentId,
      }),
      200,
      SeasonDetail,
    );
    const entries = page.divisions.flatMap((d) => d.teams).find((t) => t.id === team)
      ?.staff as TeamStaffEntry[];
    expect(entries.map((e) => (e.kind === "member" ? [e.adultId, e.position] : null))).toEqual([
      [kendra.coach.userId, "head"],
      [luis.coach.userId, "assistant"],
    ]);
    expect(member(entries, kendra.coach.userId).version).toBe(2);
    expect(member(entries, luis.coach.userId).version).toBe(2);
    expect(await orgAuditCount(w, o)).toBe(before + 1);
    expect(await orgAuditCount(w, o, "staff.position_changed")).toBe(1);
    const lines = (await orgActivityItems(sw.admin, o)).filter(
      (i) => i.action === "staff.position_changed",
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.staff?.swappedWith).toMatchObject({
      name: "Luis Ortega",
      position: { key: "assistant" },
    });
    expect(orgActivitySentence(lines[0] as never)).toBe(
      `You made Kendra Price head coach of ${T34N} (Fall 2027); Luis Ortega is now an assistant`,
    );
  });

  it("[US2-3] demoting the head to assistant needs no swap: one change, one line, the head slot is free", async () => {
    const { sw, team, luis, url } = await navy("sp-demote");
    const o = sw.org.orgId;
    const res = await sw.admin.post(url(luis.assignmentId), {
      expectedVersion: 1,
      position: "assistant",
      expectedHeadAssignmentId: null,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const entries = await teamStaffOf(sw.admin, o, sw.seasonId, team);
    expect(entries.map((e) => (e.kind === "member" ? e.position : null))).toEqual([
      "assistant",
      "assistant",
    ]);
    expect(await orgAuditCount(w, o, "staff.position_changed")).toBe(1);
    const item = (await orgActivityItems(sw.admin, o))[0];
    expect(item?.staff?.swappedWith).toBeNull();
    expect(orgActivitySentence(item as never)).toBe(
      `You made Luis Ortega assistant of ${T34N} (Fall 2027)`,
    );
  });

  it("the same position again changes and audits nothing", async () => {
    const { sw, team, luis, url } = await navy("sp-same");
    const o = sw.org.orgId;
    const before = await orgAuditCount(w, o);
    expect(
      (
        await sw.admin.post(url(luis.assignmentId), {
          expectedVersion: 1,
          position: "head",
          expectedHeadAssignmentId: luis.assignmentId,
        })
      ).status,
    ).toBe(200);
    expect(await orgAuditCount(w, o)).toBe(before);
    expect(
      member(await teamStaffOf(sw.admin, o, sw.seasonId, team), luis.coach.userId).version,
    ).toBe(1);
  });
});

describe("[FR-022] stale data is refused with who changed it and when (409 edit_conflict)", () => {
  it("a stale version names the other admin, carries the current page, and applies nothing", async () => {
    const { sw, team, luis, kendra, url } = await navy("sp-stale");
    const o = sw.org.orgId;
    const marcus = await w.signIn("sp-marcus");
    await addCoAdminWithMfa(sw.admin, o, marcus);
    // Marcus demotes Luis first (Luis is now version 2); Dana still holds Luis at version 1
    expect(
      (
        await marcus.post(url(luis.assignmentId), {
          expectedVersion: 1,
          position: "assistant",
          expectedHeadAssignmentId: null,
        })
      ).status,
    ).toBe(200);
    const before = await orgAuditCount(w, o);
    const res = await sw.admin.post(url(luis.assignmentId), {
      expectedVersion: 1,
      position: "assistant",
      expectedHeadAssignmentId: null,
    });
    expectError(res, 409, "edit_conflict");
    const c = conflictBody(res.body) ?? {};
    expect(c.changedBy).toEqual({ name: `${marcus.firstName} ${marcus.lastName}`, isMe: false });
    const luisNow = member(await teamStaffOf(marcus, o, sw.seasonId, team), luis.coach.userId);
    expect(c.changedAt).toBe(luisNow.updatedAt);
    expect(SeasonDetail.safeParse(c.current).success).toBe(true);
    expect(await orgAuditCount(w, o)).toBe(before);
    void kendra;
  });

  it("a stale expectedHeadAssignmentId (the sheet showed no head, one was made meanwhile) is 409 edit_conflict, nothing swapped", async () => {
    const sw = await staffWorld(w, "sp-stalehead");
    const o = sw.org.orgId;
    const team = sw.team[T34G] as string;
    const a = await coachUser(w, sw.admin, sw, team, "assistant", "sp-sh-a");
    const b = await coachUser(w, sw.admin, sw, team, "assistant", "sp-sh-b");
    const url = (id: string) => `${teamStaffUrl(o, sw.seasonId, team)}/${id}/position`;
    // Dana's sheet showed "no head"; meanwhile A became head
    expect(
      (
        await sw.admin.post(url(a.assignmentId), {
          expectedVersion: 1,
          position: "head",
          expectedHeadAssignmentId: null,
        })
      ).status,
    ).toBe(200);
    const res = await sw.admin.post(url(b.assignmentId), {
      expectedVersion: 1,
      position: "head",
      expectedHeadAssignmentId: null,
    });
    expectError(res, 409, "edit_conflict");
    const heads = (await teamStaffOf(sw.admin, o, sw.seasonId, team)).filter(
      (e) => e.kind === "member" && e.position === "head",
    );
    expect(heads).toHaveLength(1);
    expect(member(await teamStaffOf(sw.admin, o, sw.seasonId, team), b.coach.userId).position).toBe(
      "assistant",
    );
    // refetching and retrying with the head the page shows works
    const okRes = await sw.admin.post(url(b.assignmentId), {
      expectedVersion: 1,
      position: "head",
      expectedHeadAssignmentId: a.assignmentId,
    });
    expect(okRes.status, JSON.stringify(okRes.body)).toBe(200);
  });
});

describe("[contracts] other refusals", () => {
  it("an unknown assignment and an assignment of another team are 410; a missing position is 422", async () => {
    const { sw, luis, url } = await navy("sp-refuse");
    const other = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sp-other");
    const o = sw.org.orgId;
    const body = { expectedVersion: 1, position: "assistant", expectedHeadAssignmentId: null };
    expectError(await sw.admin.post(url(randomUUID()), body), 410, "gone");
    expectError(await sw.admin.post(url(other.assignmentId), body), 410, "gone"); // not on this team's path
    expectError(
      await sw.admin.post(url(luis.assignmentId), {
        expectedVersion: 1,
        expectedHeadAssignmentId: null,
      }),
      422,
      "validation_failed",
    );
    expectError(
      await sw.admin.post(url(luis.assignmentId), { ...body, expectedVersion: 0 }),
      422,
      "validation_failed",
    );
    expect(await orgAuditCount(w, o, "staff.position_changed")).toBe(0);
  });

  it("an archived team is 409 team_archived and an archived season 409 season_archived", async () => {
    const { sw, team, luis, url } = await navy("sp-archived");
    const o = sw.org.orgId;
    const body = { expectedVersion: 1, position: "assistant", expectedHeadAssignmentId: null };
    const base = `/v1/admin/orgs/${o}/seasons/${sw.seasonId}`;
    expect(
      (await sw.admin.post(`${base}/teams/${team}/archive`, { expectedVersion: 1 })).status,
    ).toBe(200);
    expectError(await sw.admin.post(url(luis.assignmentId), body), 409, "team_archived");
    const cur = parsed(await sw.admin.get(base), 200, SeasonDetail);
    expect((await sw.admin.post(`${base}/archive`, { expectedVersion: cur.version })).status).toBe(
      200,
    );
    expectError(await sw.admin.post(url(luis.assignmentId), body), 409, "season_archived");
  });
});
