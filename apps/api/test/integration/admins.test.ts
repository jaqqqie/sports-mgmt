// areas: admin, admin-mfa
/**
 * Managing admins (FR-012, FR-017, FR-022, FR-024, US2-5..US2-7, US3-3). Tests-first: routes/admin.ts and the 002
 * migrations do not exist yet. Admins are made through the operator functions and the public API, never by SQL inserts.
 */
import {
  AdminDetail,
  MfaStatus,
  NoticesResponse,
  OrgActivityResponse,
  OrgsResponse,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdmin,
  addCoAdminWithMfa,
  createOrg,
  enrollMfa,
  expectError,
  gotrueFactorCount,
  inviteCoAdmin,
  makeFirstAdmin,
  membershipIdOf,
  mustPassMfaCheck,
  noticeKinds,
  orgAuditCount,
  orgDetail,
  parsed,
  setUpFirstAdmin,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

/** Org O with `a` (first admin, MFA) and `b` (co-admin, MFA); optionally a third admin `c`. */
async function trio(tag: string, withThird = true) {
  const org = await createOrg(w);
  const a = await w.signIn(`adm-a-${tag}`);
  const b = await w.signIn(`adm-b-${tag}`);
  const aMfa = await setUpFirstAdmin(w, a, org.orgId);
  const bm = await addCoAdminWithMfa(a, org.orgId, b);
  let c: Actor | undefined;
  let cm: Awaited<ReturnType<typeof addCoAdminWithMfa>> | undefined;
  if (withThird) {
    c = await w.signIn(`adm-c-${tag}`);
    cm = await addCoAdminWithMfa(a, org.orgId, c);
  }
  return {
    org,
    a,
    b,
    c,
    aMfa,
    bMfa: bm.mfa,
    bMembership: bm.membershipId,
    cMembership: cm?.membershipId,
    cMfa: cm?.mfa,
  };
}
const orgCount = async (x: Actor) =>
  (await x.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount;
const kinds = async (x: Actor, prefix: string) =>
  (await noticeKinds(x)).filter((k) => k.startsWith(prefix));

describe("org page [US1-7, FR-022, FR-024, SI-8]", () => {
  it("lists the admins (name, since, second step) and open invites, the limits and what this admin can do", async () => {
    const { org, a, b, c } = await trio("page");
    const pending = await inviteCoAdmin(
      a,
      org.orgId,
      { email: "pending@example.test" },
      "Pat Pending",
    );
    const noMfa = await w.signIn("adm-page-nomfa");
    await addCoAdmin(a, org.orgId, noMfa);

    const d = await orgDetail(a, org.orgId);
    expect(d).toMatchObject({
      id: org.orgId,
      name: org.orgName,
      league: { id: org.leagueId, name: org.leagueName },
    });
    expect(d.admins.map((r) => r.adultId).sort()).toEqual(
      [a, b, c as Actor, noMfa].map((x) => x.userId).sort(),
    );
    expect(d.admins.filter((r) => r.isMe).map((r) => r.adultId)).toEqual([a.userId]);
    const names = d.admins.map((r) => `${r.firstName} ${r.lastName}`);
    expect(names).toEqual([...names].sort((x, y) => (x < y ? -1 : 1))); // sorted firstName, lastName
    expect(d.admins.find((r) => r.adultId === noMfa.userId)?.secondStep).toBe("not_set_up");
    expect(d.admins.find((r) => r.adultId === b.userId)?.secondStep).toBe("set_up");
    // names only: never e-mail or phone (FR-024)
    expect(JSON.stringify(d)).not.toContain(b.email);
    expect(JSON.stringify(d)).not.toContain(b.phone);
    expect(d.openInvites).toHaveLength(1);
    expect(d.openInvites[0]).toMatchObject({
      inviteId: pending.inviteId,
      inviteeName: "Pat Pending",
      status: "pending",
    });
    expect(d.limits).toEqual({ maxAdminsAndInvites: 10, used: 5 });
    expect(d.can).toEqual({ invite: true, leave: true });
    expect(d.activity.length).toBeLessThanOrEqual(5);
    expect(d.activity.length).toBeGreaterThan(0);
  });

  it("a sole admin cannot leave: can.leave is false", async () => {
    const org = await createOrg(w);
    const a = await w.signIn("adm-solo-page");
    await setUpFirstAdmin(w, a, org.orgId);
    expect((await orgDetail(a, org.orgId)).can).toEqual({ invite: true, leave: false });
  });

  it("an admin of two orgs sees both, sorted by name, under one check; the org count covers both [edge: admin of two orgs]", async () => {
    const first = await createOrg(w, { orgName: "Bravo Org" });
    const second = await createOrg(w, { leagueId: first.leagueId, orgName: "Alpha Org" });
    const x = await w.signIn("adm-two");
    await setUpFirstAdmin(w, x, first.orgId);
    await makeFirstAdmin(w, x, second.orgId);
    expect(await orgCount(x)).toBe(2);
    const orgs = parsed(await x.get("/v1/admin/orgs"), 200, OrgsResponse).orgs;
    expect(orgs.map((o) => o.name)).toEqual(["Alpha Org", "Bravo Org"]);
    expect(orgs[0]?.league).toEqual({ id: first.leagueId, name: first.leagueName });
    expect(parsed(await x.get("/v1/mfa"), 200, MfaStatus).adminOrgCount).toBe(2);
    expect((await x.get(`/v1/admin/orgs/${second.orgId}`)).status).toBe(200);
  });
});

describe("org activity [FR-022]", () => {
  it("latest 5 on the page; the full list newest first with a keyset cursor; no contact values or secrets", async () => {
    const { org, a } = await trio("act");
    await inviteCoAdmin(a, org.orgId, { email: "activity.secret@example.test" }, "Activity Person");
    const page1 = parsed(
      await a.get(`/v1/admin/orgs/${org.orgId}/activity`, { query: { limit: 3 } }),
      200,
      OrgActivityResponse,
    );
    expect(page1.items).toHaveLength(3);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = parsed(
      await a.get(`/v1/admin/orgs/${org.orgId}/activity`, {
        query: { limit: 50, cursor: page1.nextCursor as string },
      }),
      200,
      OrgActivityResponse,
    );
    expect(page2.nextCursor).toBeNull();
    const all = [...page1.items, ...page2.items];
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length); // no overlap
    const times = all.map((i) => Date.parse(i.at));
    expect(times).toEqual([...times].sort((x, y) => y - x)); // newest first
    const actions = all.map((i) => i.action);
    for (const expected of [
      "org.created",
      "admin_invite.created",
      "admin_invite.accepted_direct",
      "admin.mfa_enrolled",
      "admin_invite.confirmed",
    ])
      expect(actions, expected).toContain(expected);
    expect(all.find((i) => i.action === "org.created")?.actor).toEqual({ kind: "operator" });
    expect(all.find((i) => i.action === "admin.mfa_enrolled")?.method).toBe("passkey");
    const mine = all.find((i) => i.action === "admin_invite.created");
    expect(mine?.actor).toEqual({
      kind: "adult",
      name: `${a.firstName} ${a.lastName}`,
      isMe: true,
    });
    const text = JSON.stringify(all);
    expect(text).not.toContain("activity.secret@example.test");
    expect(text).not.toMatch(/token|secret/i);
    // the page's "latest 5" are the first five of the full list
    expect((await orgDetail(a, org.orgId)).activity.map((i) => i.id)).toEqual(
      all.slice(0, 5).map((i) => i.id),
    );
  });

  it("an org rename shows before and after (operator only in this slice)", async () => {
    const { org, a } = await trio("rename", false);
    await w.sql("select ops.rename_org($1::uuid, $2)", [org.orgId, "Renamed Chargers"]);
    const items = parsed(
      await a.get(`/v1/admin/orgs/${org.orgId}/activity`),
      200,
      OrgActivityResponse,
    ).items;
    const r = items.find((i) => i.action === "org.renamed");
    expect(r?.actor).toEqual({ kind: "operator" });
    expect(r?.changes).toEqual([{ field: "name", before: org.orgName, after: "Renamed Chargers" }]);
    expect((await orgDetail(a, org.orgId)).name).toBe("Renamed Chargers"); // seen at the next load
  });
});

describe("removing an admin [US2-5, FR-017]", () => {
  it("the removed admin loses access at once, on the phone they are signed in on, and is told who removed them", async () => {
    const { org, a, b, c, bMembership } = await trio("rm");
    expect((await b.get(`/v1/admin/orgs/${org.orgId}`)).status).toBe(200);
    expect(await orgCount(b)).toBe(1);
    expect((await a.post(`/v1/admin/orgs/${org.orgId}/admins/${bMembership}/remove`)).status).toBe(
      204,
    );

    // same session, same token, next statement
    expectError(await b.get(`/v1/admin/orgs/${org.orgId}`), 404, "not_found");
    expect(parsed(await b.get("/v1/admin/orgs"), 200, OrgsResponse).orgs).toEqual([]);
    expect(await orgCount(b)).toBe(0);
    expect(parsed(await b.get("/v1/mfa"), 200, MfaStatus).adminOrgCount).toBe(0);
    expectError(await b.post("/v1/mfa/enroll", { kind: "totp" }), 403, "not_admin");
    expect(await orgAuditCount(w, org.orgId, "admin.removed")).toBe(1);

    const mine = parsed(
      await b.get("/v1/notices", { query: { limit: 50 } }),
      200,
      NoticesResponse,
    ).items.find((i) => i.kind === "admin_removed");
    expect(mine?.audience).toBe("subject");
    expect(mine?.params.actorName).toBe(`${a.firstName} ${a.lastName}`);
    expect(mine?.organizationId).toBe(org.orgId);
    // every remaining admin other than the actor is told
    expect(await kinds(c as Actor, "admin_removed")).toEqual(["admin_removed:admin"]);
    expect(await kinds(a, "admin_removed")).toEqual([]);
    // the notice about an org they no longer administer opens nothing: the target is "none" or an org they can't read
    expect(mine?.target.type === "none" || mine?.target.type === "admin_org").toBe(true);
  });

  it("an admin and their data stay separate: removal does not delete their second step or their other roles", async () => {
    const { org, a, b, bMembership } = await trio("rm2", false);
    await a.post(`/v1/admin/orgs/${org.orgId}/admins/${bMembership}/remove`);
    const s = parsed(await b.get("/v1/mfa"), 200, MfaStatus);
    expect(s.factor).toEqual({ kind: "passkey" }); // one factor per adult, kept
    const rows = await w.sql<{ status: string; ended_by_kind: string; ended_by_adult_id: string }>(
      "select status::text, ended_by_kind::text, ended_by_adult_id from app.membership where id = $1",
      [bMembership],
    );
    expect(rows).toEqual([
      { status: "removed", ended_by_kind: "adult", ended_by_adult_id: a.userId },
    ]);
  });

  it("can be re-invited afterwards: a new membership row, the old one stays as history", async () => {
    const { org, a, b, bMembership } = await trio("rm3", false);
    await a.post(`/v1/admin/orgs/${org.orgId}/admins/${bMembership}/remove`);
    const again = await addCoAdmin(a, org.orgId, b);
    expect(again.membershipId).not.toBe(bMembership);
    const rows = await w.sql<{ status: string }>(
      "select status::text from app.membership where organization_id = $1 and adult_id = $2 order by started_at",
      [org.orgId, b.userId],
    );
    expect(rows.map((r) => r.status)).toEqual(["removed", "active"]);
    expect(await orgCount(b)).toBe(1);
    // one factor per adult: their old second step is still there, and still needed on a new session
    expect(parsed(await b.get("/v1/mfa"), 200, MfaStatus).factor).toEqual({ kind: "passkey" });
    expectError(await (await w.secondSession(b)).get("/v1/admin/orgs"), 403, "mfa_required");
  });

  it("[US2-7] removing yourself is 409 not_eligible_target; the only admin leaving is 409 last_admin; both change nothing", async () => {
    const org = await createOrg(w);
    const a = await w.signIn("adm-last");
    await setUpFirstAdmin(w, a, org.orgId);
    const mine = await membershipIdOf(a, org.orgId, a);
    expectError(
      await a.post(`/v1/admin/orgs/${org.orgId}/admins/${mine}/remove`),
      409,
      "not_eligible_target",
    );
    expectError(await a.post(`/v1/admin/orgs/${org.orgId}/leave`), 409, "last_admin");
    expect(await orgCount(a)).toBe(1);
    expect((await orgDetail(a, org.orgId)).admins).toHaveLength(1);
    expect(await orgAuditCount(w, org.orgId, "admin.removed")).toBe(0);
    expect(await orgAuditCount(w, org.orgId, "admin.left")).toBe(0);
  });

  it("a membership of another org, or an unknown id, is 404 (the existence is not revealed)", async () => {
    const one = await trio("rm-x1", false);
    const two = await trio("rm-x2", false);
    expectError(
      await one.a.post(`/v1/admin/orgs/${one.org.orgId}/admins/${two.bMembership}/remove`),
      404,
      "not_found",
    );
    expectError(
      await one.a.post(
        `/v1/admin/orgs/${one.org.orgId}/admins/00000000-0000-4000-8000-000000000000/remove`,
      ),
      404,
      "not_found",
    );
    expect((await two.b.get(`/v1/admin/orgs/${two.org.orgId}`)).status).toBe(200);
  });
});

describe("leaving [US2-6]", () => {
  it("the admin loses access at once and the others are told; one entry", async () => {
    const { org, a, b, c } = await trio("lv");
    expect((await b.post(`/v1/admin/orgs/${org.orgId}/leave`)).status).toBe(204);
    expectError(await b.get(`/v1/admin/orgs/${org.orgId}`), 404, "not_found");
    expect(await orgCount(b)).toBe(0);
    expect(await orgAuditCount(w, org.orgId, "admin.left")).toBe(1);
    expect(await kinds(a, "admin_left")).toEqual(["admin_left:admin"]);
    expect(await kinds(c as Actor, "admin_left")).toEqual(["admin_left:admin"]);
    expect(await kinds(b, "admin_left")).toEqual([]);
    const row = await w.sql<{ status: string }>(
      "select status::text from app.membership where organization_id = $1 and adult_id = $2",
      [org.orgId, b.userId],
    );
    expect(row).toEqual([{ status: "left" }]);
  });

  it("needs the MFA check (SI-9): an unchecked session of the same admin cannot leave", async () => {
    const { org, b } = await trio("lv2", false);
    const phone = await w.secondSession(b);
    expectError(await phone.post(`/v1/admin/orgs/${org.orgId}/leave`), 403, "mfa_required");
    expect(await orgCount(b)).toBe(1);
  });
});

describe("admin detail [SI-8]", () => {
  it("reports what each admin may do: others can be removed and reset; me can leave but not remove myself", async () => {
    const { org, a, b, bMembership } = await trio("det", false);
    const other = parsed(
      await a.get(`/v1/admin/orgs/${org.orgId}/admins/${bMembership}`),
      200,
      AdminDetail,
    );
    expect(other).toMatchObject({
      adultId: b.userId,
      isMe: false,
      secondStep: "set_up",
      can: { remove: true, resetSecondStep: true, leave: false },
    });
    const mine = parsed(
      await a.get(`/v1/admin/orgs/${org.orgId}/admins/${await membershipIdOf(a, org.orgId, a)}`),
      200,
      AdminDetail,
    );
    expect(mine).toMatchObject({
      adultId: a.userId,
      isMe: true,
      can: { remove: false, resetSecondStep: false, leave: true },
    });
  });

  it("an admin without a second step cannot be reset (nothing to reset), but can be removed", async () => {
    const { org, a } = await trio("det2", false);
    const x = await w.signIn("adm-det2-x");
    const { membershipId } = await addCoAdmin(a, org.orgId, x);
    const d = parsed(
      await a.get(`/v1/admin/orgs/${org.orgId}/admins/${membershipId}`),
      200,
      AdminDetail,
    );
    expect(d.secondStep).toBe("not_set_up");
    expect(d.can).toEqual({ remove: true, resetSecondStep: false, leave: false });
    expectError(
      await a.post(`/v1/admin/orgs/${org.orgId}/admins/${membershipId}/reset-mfa`),
      404,
      "not_found",
    );
  });
});

describe("a co-admin resets another admin's second step [US3-3, FR-010, FR-012]", () => {
  it("the factor and codes are removed, the admin loses freshness on every phone at once, all other admins are told, and they set up a new factor on their own sign-in", async () => {
    const { org, a, b, c, bMfa, bMembership } = await trio("reset");
    const bPhone = await w.secondSession(b);
    await mustPassMfaCheck(bPhone, bMfa);
    expect((await bPhone.get("/v1/admin/orgs")).status).toBe(200);

    expect(
      (await a.post(`/v1/admin/orgs/${org.orgId}/admins/${bMembership}/reset-mfa`)).status,
    ).toBe(204);

    const f = await w.sql<{ status: string; removed_reason: string; removed_by_adult_id: string }>(
      "select status::text, removed_reason::text, removed_by_adult_id from app.mfa_factor where auth_factor_id = $1",
      [bMfa.factorId],
    );
    expect(f).toEqual([
      { status: "removed", removed_reason: "co_admin_reset", removed_by_adult_id: a.userId },
    ]);
    expect(await gotrueFactorCount(w, b.userId)).toBe(0);
    expect(w.deletedFactorIds).toContain(bMfa.factorId);

    // every phone of b is signed out (F1): a stolen session cannot outlive the reset
    for (const phone of [b, bPhone])
      expectError(await phone.get("/v1/admin/orgs"), 401, "unauthenticated");
    const bNew = await w.secondSession(b); // b signs in again with the e-mail code
    expectError(await bNew.get("/v1/admin/orgs"), 403, "mfa_required");
    const s = parsed(await bNew.get("/v1/mfa"), 200, MfaStatus);
    expect(s.factor).toBeNull();
    expect(s.adminOrgCount).toBe(1); // still an admin: only the second step was removed
    // the resetter gained nothing: a's own state is untouched and a cannot act as b
    expect((await a.get(`/v1/admin/orgs/${org.orgId}`)).status).toBe(200);
    expect(
      (await orgDetail(a, org.orgId)).admins.find((r) => r.adultId === b.userId)?.secondStep,
    ).toBe("not_set_up");

    // notices: the subject, and every admin except the actor (data-model §3.11)
    expect(await orgAuditCount(w, org.orgId, "admin.mfa_reset")).toBe(1);
    expect(await kinds(bNew, "admin_mfa_reset")).toEqual(["admin_mfa_reset:subject"]);
    expect(await kinds(c as Actor, "admin_mfa_reset")).toEqual(["admin_mfa_reset:admin"]);
    expect(await kinds(a, "admin_mfa_reset")).toEqual([]);
    const sub = parsed(
      await bNew.get("/v1/notices", { query: { limit: 50 } }),
      200,
      NoticesResponse,
    ).items.find((i) => i.kind === "admin_mfa_reset");
    expect(sub?.params.method).toBe("co_admin");

    // setup again with a new factor
    const fresh = await enrollMfa(bNew, "passkey");
    expect(fresh.factorId).not.toBe(bMfa.factorId);
    expect((await bNew.get("/v1/admin/orgs")).status).toBe(200);
  });

  it("not yourself (409 not_eligible_target); a stranger's membership is 404", async () => {
    const { org, a } = await trio("reset2", false);
    const mine = await membershipIdOf(a, org.orgId, a);
    expectError(
      await a.post(`/v1/admin/orgs/${org.orgId}/admins/${mine}/reset-mfa`),
      409,
      "not_eligible_target",
    );
    const other = await trio("reset2x", false);
    expectError(
      await a.post(`/v1/admin/orgs/${org.orgId}/admins/${other.bMembership}/reset-mfa`),
      404,
      "not_found",
    );
    expect(parsed(await other.b.get("/v1/mfa"), 200, MfaStatus).factor).not.toBeNull();
  });

  it("an admin who is not checked cannot reset anyone (FR-006), and the target keeps their factor", async () => {
    const { org, a, b, bMembership } = await trio("reset3", false);
    const unchecked = await w.secondSession(a);
    expectError(
      await unchecked.post(`/v1/admin/orgs/${org.orgId}/admins/${bMembership}/reset-mfa`),
      403,
      "mfa_required",
    );
    expect(parsed(await b.get("/v1/mfa"), 200, MfaStatus).factor).not.toBeNull();
  });
});
