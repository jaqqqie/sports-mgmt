// areas: admin, league
/**
 * 026-no-second-sign-in, T2. Admins who signed in with the email code alone (no factor, no check) read and change what their role allows, org A still gets
 * nothing from org B, and the old second-step routes are gone.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { makeLeagueAdmin } from "./_league-util.js";
import { createLeague, createOrg, expectError, makeFirstAdmin, seasonBody } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

async function fixture() {
  const orgA = await createOrg(w);
  const orgB = await createOrg(w);
  const adminA = await w.signIn("nss-a");
  const adminB = await w.signIn("nss-b");
  await makeFirstAdmin(w, adminA, orgA.orgId); // never enrolls a factor
  await makeFirstAdmin(w, adminB, orgB.orgId);
  return { orgA, orgB, adminA, adminB };
}

describe("an admin with only the email sign-in", () => {
  it("lists their orgs, reads an org page and creates a season", async () => {
    const f = await fixture();

    const list = await f.adminA.get<{ orgs: { id: string }[] }>("/v1/admin/orgs");
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.orgs.map((o) => o.id)).toContain(f.orgA.orgId);

    const page = await f.adminA.get(`/v1/admin/orgs/${f.orgA.orgId}`);
    expect(page.status, JSON.stringify(page.body)).toBe(200);

    const season = await f.adminA.post(`/v1/admin/orgs/${f.orgA.orgId}/seasons`, seasonBody());
    expect(season.status, JSON.stringify(season.body)).toBe(201);
  });

  it("a league admin reads their league", async () => {
    const league = await createLeague(w);
    const lead = await w.signIn("nss-lead");
    await makeLeagueAdmin(w, lead, league.id);

    const res = await lead.get(`/v1/admin/leagues/${league.id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const list = await lead.get<{ leagues: { id: string }[] }>("/v1/admin/leagues");
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.leagues.map((l) => l.id)).toContain(league.id);
  });

  it("org A's admin still gets 404 on org B", async () => {
    const f = await fixture();
    expectError(await f.adminA.get(`/v1/admin/orgs/${f.orgB.orgId}`), 404, "not_found");
    expectError(
      await f.adminA.post(`/v1/admin/orgs/${f.orgB.orgId}/seasons`, seasonBody()),
      404,
      "not_found",
    );
    // and org B's admin cannot see org A in their list
    const list = await f.adminB.get<{ orgs: { id: string }[] }>("/v1/admin/orgs");
    expect(list.status).toBe(200);
    expect(list.body.orgs.map((o) => o.id)).not.toContain(f.orgA.orgId);
  });
});

describe("the second-step routes are gone", () => {
  it("POST /v1/mfa/enroll answers 404", async () => {
    const f = await fixture();
    const res = await f.adminA.post("/v1/mfa/enroll", { kind: "passkey" });
    expect(res.status, JSON.stringify(res.body)).toBe(404);
  });

  it("POST .../admins/:membershipId/reset-mfa answers 404", async () => {
    const f = await fixture();
    const res = await f.adminA.post(
      `/v1/admin/orgs/${f.orgA.orgId}/admins/${randomUUID()}/reset-mfa`,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(404);
  });
});
