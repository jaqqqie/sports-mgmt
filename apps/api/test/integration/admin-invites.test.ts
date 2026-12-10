// areas: admin, guardian-invites, admin-mfa
/**
 * Admin invites: the invitee side and the admin's side of creating and confirming (FR-013..FR-018, US1-1, US1-2,
 * US2-1..US2-4). Tests-first: routes/admin-invites.ts, routes/admin.ts and the 002 migrations do not exist yet.
 * Expiry is made by moving columns with `w.sql`; operator invites are made through `ops.*` as the owner.
 */
import {
  AdminAcceptance,
  AdminInviteLookupResponse,
  AdminReshareResponse,
  NoticesResponse,
  OrgDetail,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdmin,
  createOrg,
  DAY_MS,
  enrollMfa,
  expectError,
  inviteCoAdmin,
  makeFirstAdmin,
  newInviteToken,
  noticeKinds,
  operatorInvite,
  orgAuditCount,
  orgDetail,
  parsed,
  setUpFirstAdmin,
  tokenFromAdminInviteUrl,
  tokenHashHex,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const lookup = async (a: Actor, token: string) =>
  parsed(await a.post("/v1/admin-invites/lookup", { token }), 200, AdminInviteLookupResponse);
const INVALID = { state: "invalid" };

/** An org whose first admin (with MFA) is `admin`. */
async function scene(tag: string) {
  const org = await createOrg(w);
  const admin = await w.signIn(`ai-a-${tag}`);
  await setUpFirstAdmin(w, admin, org.orgId);
  return { org, admin };
}

describe("the operator's first-admin invite [US1-1, US1-2, FR-015]", () => {
  it("lookup names the org, its league and the inviter ('Sports app team', no first name) and says no confirmation is needed", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("ai-first-1");
    const inv = await operatorInvite(w, org.orgId, { email: hal.email, name: "Hal Admin" });
    const out = await lookup(hal, inv.token);
    expect(out).toEqual({
      state: "valid",
      inviteId: inv.inviteId,
      inviter: { kind: "operator" },
      orgName: org.orgName,
      leagueName: org.leagueName,
      needsConfirmation: false,
      role: {
        key: "org_admin",
        label: "Admin",
        description: "Everything: seasons, teams, people and settings. Needs the Face ID step.",
        needsMfa: true,
        isAdmin: true,
        scope: "org",
      },
      team: null,
    });
  });

  it("accept makes them an admin at once: Admin tab count, membership, audit and notice; no MFA yet [US1-2, US1-3]", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("ai-first-2");
    const inv = await operatorInvite(w, org.orgId, { email: hal.email });
    expect((await hal.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(0);
    const res = await hal.post("/v1/admin-invites/accept", { token: inv.token });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ state: "admin" });

    expect((await hal.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(1);
    const m = await w.sql<{ status: string; role: string; source_invite_id: string }>(
      "select status::text, role::text, source_invite_id from app.membership where organization_id = $1 and adult_id = $2",
      [org.orgId, hal.userId],
    );
    expect(m).toEqual([{ status: "active", role: "org_admin", source_invite_id: inv.inviteId }]);
    expect(await orgAuditCount(w, org.orgId, "admin_invite.accepted_direct")).toBe(1);
    expect(await noticeKinds(hal)).toContain("admin_joined:subject");
    // no organization data without the second step (FR-006)
    expectError(await hal.get(`/v1/admin/orgs/${org.orgId}`), 403, "mfa_required");
    // the invite link is single-use
    expect(await lookup(hal, inv.token)).toEqual(INVALID);
    expectError(
      await hal.post("/v1/admin-invites/accept", { token: inv.token }),
      410,
      "invite_invalid",
    );
  });

  it("the token is stored only as its SHA-256", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("ai-first-3");
    const inv = await operatorInvite(w, org.orgId, { email: hal.email });
    const row = await w.sql<{ h: string }>(
      "select encode(token_hash, 'hex') as h from app.admin_invite where id = $1",
      [inv.inviteId],
    );
    expect(row[0]?.h).toBe(tokenHashHex(inv.token));
    expect(
      JSON.stringify(
        await w.sql("select to_jsonb(i) as r from app.admin_invite i where id = $1", [
          inv.inviteId,
        ]),
      ),
    ).not.toContain(inv.token);
  });

  it("an org that already has an admin refuses a second operator invite (SI-5)", async () => {
    const { org } = await scene("op-refused");
    await expect(operatorInvite(w, org.orgId, { email: "x@example.test" })).rejects.toThrow();
  });
});

describe("a link that is no longer valid reveals nothing [FR-014, US2-4]", () => {
  it("unknown tokens: lookup is exactly { state: 'invalid' }; accept and decline are 410 invite_invalid", async () => {
    const x = await w.signIn("ai-inv-1");
    const t = newInviteToken();
    const out = await x.post("/v1/admin-invites/lookup", { token: t });
    expect(out.status).toBe(200);
    expect(out.body).toEqual(INVALID);
    expectError(await x.post("/v1/admin-invites/accept", { token: t }), 410, "invite_invalid");
    expectError(await x.post("/v1/admin-invites/decline", { token: t }), 410, "invite_invalid");
  });

  it("revoked, declined, accepted, confirmed and expired links all look the same as an unknown one", async () => {
    const { org, admin } = await scene("same");
    const people = await Promise.all(
      ["a", "b", "c", "d", "e"].map((k) => w.signIn(`ai-same-${k}`)),
    );
    const [pRevoked, pDeclined, pAccepted, pConfirmed, pExpired] = people as [
      Actor,
      Actor,
      Actor,
      Actor,
      Actor,
    ];

    const revoked = await inviteCoAdmin(admin, org.orgId, pRevoked);
    expect((await admin.post(`/v1/admin/invites/${revoked.inviteId}/revoke`)).status).toBe(204);
    const declined = await inviteCoAdmin(admin, org.orgId, pDeclined);
    expect(
      (await pDeclined.post("/v1/admin-invites/decline", { token: declined.token })).status,
    ).toBe(204);
    const accepted = await inviteCoAdmin(admin, org.orgId, pAccepted);
    await pAccepted.post("/v1/admin-invites/accept", { token: accepted.token });
    const confirmed = await inviteCoAdmin(admin, org.orgId, pConfirmed);
    await pConfirmed.post("/v1/admin-invites/accept", { token: confirmed.token });
    await admin.post(`/v1/admin/invites/${confirmed.inviteId}/confirm`);
    const expired = await inviteCoAdmin(admin, org.orgId, pExpired);
    await w.sql(
      "update app.admin_invite set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = $1",
      [expired.inviteId],
    );

    const stranger = await w.signIn("ai-same-stranger");
    for (const [name, t] of Object.entries({ revoked, declined, accepted, confirmed, expired })) {
      const res = await stranger.post("/v1/admin-invites/lookup", { token: t.token });
      expect(res.body, name).toEqual(INVALID);
    }
    for (const [t, who] of [
      [revoked, pRevoked],
      [declined, pDeclined],
      [expired, pExpired],
    ] as const)
      expectError(
        await who.post("/v1/admin-invites/accept", { token: t.token }),
        410,
        "invite_invalid",
      );
    // an accepted-but-unconfirmed link is spent: a second person cannot take it over
    expectError(
      await stranger.post("/v1/admin-invites/accept", { token: accepted.token }),
      410,
      "invite_invalid",
    );
  });

  it("an /i (guardian) token is not an admin invite and vice versa", async () => {
    const { org, admin } = await scene("kinds");
    const x = await w.signIn("ai-kinds-x");
    const inv = await inviteCoAdmin(admin, org.orgId, x);
    expectError(await x.post("/v1/invites/accept", { token: inv.token }), 410, "invite_invalid");
    expect((await x.post("/v1/invites/lookup", { token: inv.token })).body).toEqual({
      state: "invalid",
    });
  });

  it("lookup and accept are limited to 10 lookups a minute per adult: the 11th is 429 rate_limited", async () => {
    const x = await w.signIn("ai-rate");
    for (let i = 0; i < 10; i++)
      expect((await x.post("/v1/admin-invites/lookup", { token: newInviteToken() })).status).toBe(
        200,
      );
    expectError(
      await x.post("/v1/admin-invites/lookup", { token: newInviteToken() }),
      429,
      "rate_limited",
    );
  });
});

describe("a co-admin invite, invitee side [US2-2, FR-015, FR-016]", () => {
  it("lookup shows the inviter's first name and says confirmation is needed; accept waits for confirmation and grants nothing", async () => {
    const { org, admin } = await scene("co-1");
    const bea = await w.signIn("ai-co-1");
    const inv = await inviteCoAdmin(admin, org.orgId, bea, "Bea Newadmin");
    const out = await lookup(bea, inv.token);
    expect(out).toEqual({
      state: "valid",
      inviteId: inv.inviteId,
      inviter: { kind: "adult", firstName: admin.firstName },
      orgName: org.orgName,
      leagueName: org.leagueName,
      needsConfirmation: true,
      role: {
        key: "org_admin",
        label: "Admin",
        description: "Everything: seasons, teams, people and settings. Needs the Face ID step.",
        needsMfa: true,
        isAdmin: true,
        scope: "org",
      },
      team: null,
    });
    const res = await bea.post("/v1/admin-invites/accept", { token: inv.token });
    expect(res.body).toEqual({ state: "awaiting_confirmation" });
    // not an admin: no tab, no data, no role
    expect((await bea.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(0);
    expect((await bea.get<{ orgs: unknown[] }>("/v1/admin/orgs")).body).toEqual({ orgs: [] });
    expectError(await bea.get(`/v1/admin/orgs/${org.orgId}`), 404, "not_found");
    expectError(await bea.post("/v1/mfa/enroll", { kind: "totp" }), 403, "not_admin");
    expect(
      await w.sql("select 1 from app.membership where organization_id = $1 and adult_id = $2", [
        org.orgId,
        bea.userId,
      ]),
    ).toHaveLength(0);
    // the admin list shows the invite as awaiting confirmation
    const d = await orgDetail(admin, org.orgId);
    expect(d.openInvites.map((i) => i.status)).toEqual(["awaiting_confirmation"]);
  });

  it("decline is 204, kills the link and tells the admins", async () => {
    const { org, admin } = await scene("co-2");
    const bea = await w.signIn("ai-co-2");
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    expect((await bea.post("/v1/admin-invites/decline", { token: inv.token })).status).toBe(204);
    expect(await lookup(bea, inv.token)).toEqual(INVALID);
    expect((await noticeKinds(admin)).filter((k) => k.startsWith("admin_invite_declined"))).toEqual(
      ["admin_invite_declined:admin"],
    );
    expect((await orgDetail(admin, org.orgId)).openInvites).toEqual([]);
  });

  it("your own link: lookup says own_invite, accept is 409 cannot_accept_own_invite", async () => {
    const { org, admin } = await scene("co-3");
    const inv = await inviteCoAdmin(admin, org.orgId, { email: "someone@example.test" });
    expect(await lookup(admin, inv.token)).toEqual({ state: "own_invite" });
    expectError(
      await admin.post("/v1/admin-invites/accept", { token: inv.token }),
      409,
      "cannot_accept_own_invite",
    );
  });

  it("already an admin: lookup says already_admin; accepting closes the invite without changes", async () => {
    const { org, admin } = await scene("co-4");
    const bea = await w.signIn("ai-co-4");
    await addCoAdmin(admin, org.orgId, bea);
    const again = await inviteCoAdmin(admin, org.orgId, bea);
    expect(await lookup(bea, again.token)).toEqual({
      state: "already_admin",
      role: { key: "org_admin", label: "Admin", isAdmin: true },
    });
    const res = await bea.post("/v1/admin-invites/accept", { token: again.token });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ state: "already_admin" });
    expect(await lookup(bea, again.token)).toEqual(INVALID);
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.membership where organization_id = $1 and adult_id = $2 and status = 'active'",
      [org.orgId, bea.userId],
    );
    expect(rows[0]?.n).toBe(1);
    expect((await orgDetail(admin, org.orgId)).openInvites).toEqual([]);
    expect(await orgAuditCount(w, org.orgId, "admin_invite.closed_already_admin")).toBe(1);
  });

  it("a person with no profile cannot look up or accept (409 profile_required)", async () => {
    const { org, admin } = await scene("co-5");
    const noProfile = await w.signIn("ai-co-5", { profile: false });
    const inv = await inviteCoAdmin(admin, org.orgId, noProfile);
    expectError(
      await noProfile.post("/v1/admin-invites/lookup", { token: inv.token }),
      409,
      "profile_required",
    );
    expectError(
      await noProfile.post("/v1/admin-invites/accept", { token: inv.token }),
      409,
      "profile_required",
    );
  });
});

describe("creating an invite [US2-1, FR-013, FR-014, FR-018]", () => {
  it("returns the pending row, the link in the app's form and a share message without the org name; stores only the hash and the contact for admins", async () => {
    const { org, admin } = await scene("mk-1");
    const res = await admin.post(`/v1/admin/orgs/${org.orgId}/invites`, {
      inviteeName: "Bea Newadmin",
      contact: { kind: "phone", value: "+14155550123" },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const body = res.body as {
      invite: Record<string, unknown>;
      inviteUrl: string;
      shareMessage: string;
    };
    const token = tokenFromAdminInviteUrl(body.inviteUrl);
    expect(body.inviteUrl).toMatch(/^sportsmgmt:\/\/a#t=/);
    expect(body.invite).toMatchObject({ inviteeName: "Bea Newadmin", status: "pending" });
    expect(String(body.invite.inviterName)).toContain(admin.firstName);
    expect(
      Math.abs(Date.parse(String(body.invite.expiresAt)) - (Date.now() + 7 * DAY_MS)),
    ).toBeLessThan(120_000);
    expect(body.shareMessage).toBe(
      `${admin.firstName} invited you to help run an organization on Sports. Open this link on your phone: ${body.inviteUrl}`,
    );
    expect(body.shareMessage).not.toContain(org.orgName); // forwardable
    const row = await w.sql<{ h: string; k: string; v: string }>(
      "select encode(i.token_hash, 'hex') as h, c.contact_kind::text as k, c.contact_value as v from app.admin_invite i join app.admin_invite_contact c on c.invite_id = i.id where i.organization_id = $1 and i.token_hash = decode($2, 'hex')",
      [org.orgId, tokenHashHex(token)],
    );
    expect(row).toEqual([{ h: tokenHashHex(token), k: "phone", v: "+14155550123" }]);
    // [FR-021/FR-013] the contact is in the sensitive audit side only; nothing is sent by the platform
    const pub = await w.sql<{ t: string }>(
      "select to_jsonb(e)::text as t from audit.entry e where e.action = 'admin_invite.created' and e.organization_ids @> array[$1::uuid]",
      [org.orgId],
    );
    expect(pub.map((r) => r.t).join()).not.toContain("+14155550123");
    expect(pub.map((r) => r.t).join()).not.toContain(token);
  });

  it("[FR-013] the platform sends no text or e-mail: the reply is only the row, the link and the share message", async () => {
    // There is no SMS or e-mail sender anywhere in apps/api/src, so the only outbound channel to watch is push.
    // A lone admin has no co-admins to notify, so nothing at all may be handed to the push sender, and in
    // particular nothing goes to the invitee's contact.
    const { org, admin } = await scene("mk-sms");
    await w.runDispatcher(); // flush what setting the scene queued
    w.push.clear();
    const res = await admin.post(`/v1/admin/orgs/${org.orgId}/invites`, {
      inviteeName: "Cy Nosms",
      contact: { kind: "phone", value: "+14155550177" },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(Object.keys(res.body as object).sort()).toEqual([
      "invite",
      "inviteUrl",
      "replayed",
      "shareMessage",
    ]);
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
    expect(JSON.stringify(w.push.messages)).not.toContain("+14155550177");
  });

  it("the co-admins are told (admin_invite_sent), the acting admin is not", async () => {
    const { org, admin } = await scene("mk-2");
    const b = await w.signIn("ai-mk-2b");
    await addCoAdmin(admin, org.orgId, b);
    const before = await noticeKinds(admin);
    await inviteCoAdmin(admin, org.orgId, { email: "newbie@example.test" });
    expect((await noticeKinds(b)).filter((k) => k.startsWith("admin_invite_sent"))).toEqual([
      "admin_invite_sent:admin",
    ]);
    expect(await noticeKinds(admin)).toEqual(before);
  });

  it("validates the body: a name, and an e-mail or an E.164 phone", async () => {
    const { org, admin } = await scene("mk-3");
    const url = `/v1/admin/orgs/${org.orgId}/invites`;
    expectError(
      await admin.post(url, {
        inviteeName: "",
        contact: { kind: "email", value: "a@example.test" },
      }),
      422,
      "validation_failed",
    );
    expectError(
      await admin.post(url, {
        inviteeName: "X",
        contact: { kind: "email", value: "not-an-email" },
      }),
      422,
      "validation_failed",
    );
    expectError(
      await admin.post(url, { inviteeName: "X", contact: { kind: "phone", value: "4155550123" } }),
      422,
      "validation_failed",
    );
    expectError(await admin.post(url, { inviteeName: "X" }), 422, "validation_failed");
  });

  it("[FR-018] at most 10 admins plus open invites: the 11th is 409 admin_limit; revoking one makes room", async () => {
    const { org, admin } = await scene("limit");
    const ids: string[] = [];
    for (let i = 0; i < 9; i++)
      ids.push(
        (
          await inviteCoAdmin(admin, org.orgId, {
            email: `limit-${i}-${Math.random().toString(36).slice(2, 8)}@example.test`,
          })
        ).inviteId,
      );
    const full = await orgDetail(admin, org.orgId);
    expect(full.limits).toEqual({ maxAdminsAndInvites: 10, used: 10 });
    expect(full.can.invite).toBe(false);
    expectError(
      await admin.post(`/v1/admin/orgs/${org.orgId}/invites`, {
        inviteeName: "One Too Many",
        contact: { kind: "email", value: "toomany@example.test" },
      }),
      409,
      "admin_limit",
    );
    expect((await admin.post(`/v1/admin/invites/${ids[0]}/revoke`)).status).toBe(204);
    const room = await orgDetail(admin, org.orgId);
    expect(room.limits.used).toBe(9);
    expect(room.can.invite).toBe(true);
    await inviteCoAdmin(admin, org.orgId, { email: "fits@example.test" });
  });

  it("creation is limited to 20 a day per adult (429 rate_limited)", async () => {
    // two orgs so the 10-per-org cap is not what stops us
    const a = await scene("rate-a");
    const b = await w.sql<{ id: string }>("select ops.create_org($1::uuid, $2) as id", [
      a.org.leagueId,
      `Org2${Math.random().toString(36).slice(2, 8)}`,
    ]);
    const orgB = (b[0] as { id: string }).id;
    // make `a.admin` admin of orgB as well (operator invite, accepted)
    await makeFirstAdmin(w, a.admin, orgB);
    let created = 0;
    let last = 0;
    for (let i = 0; i < 21; i++) {
      const org = i % 2 === 0 ? a.org.orgId : orgB;
      const res = await a.admin.post(`/v1/admin/orgs/${org}/invites`, {
        inviteeName: "Rate",
        contact: {
          kind: "email",
          value: `rate-${i}-${Math.random().toString(36).slice(2, 8)}@example.test`,
        },
      });
      last = res.status;
      if (res.status === 201) {
        created++;
        // keep both orgs under their cap by revoking straight away
        await a.admin.post(
          `/v1/admin/invites/${(res.body as { invite: { inviteId: string } }).invite.inviteId}/revoke`,
        );
      } else break;
    }
    expect(created).toBe(20);
    expect(last).toBe(429);
  });
});

describe("share again and revoke [US2-3]", () => {
  it("share again: a new link works, the old one stops at once, the expiry restarts; audited, nobody notified", async () => {
    const { org, admin } = await scene("re-1");
    const b = await w.signIn("ai-re-1b");
    await addCoAdmin(admin, org.orgId, b);
    const bea = await w.signIn("ai-re-1c");
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    await w.sql("update app.admin_invite set expires_at = now() + interval '1 day' where id = $1", [
      inv.inviteId,
    ]);
    const before = await noticeKinds(b);
    const out = parsed(
      await admin.post(`/v1/admin/invites/${inv.inviteId}/reshare`),
      200,
      AdminReshareResponse,
    );
    const fresh = tokenFromAdminInviteUrl(out.inviteUrl);
    expect(fresh).not.toBe(inv.token);
    expect(out.shareMessage).toContain(out.inviteUrl);
    expect(Math.abs(Date.parse(out.expiresAt) - (Date.now() + 7 * DAY_MS))).toBeLessThan(120_000);
    expect(await lookup(bea, inv.token)).toEqual(INVALID);
    expect((await lookup(bea, fresh)).state).toBe("valid");
    expect(await orgAuditCount(w, org.orgId, "admin_invite.link_reissued")).toBe(1);
    expect(await noticeKinds(b)).toEqual(before);
  });

  it("revoke: 204, the link stops at once, co-admins get admin_invite_revoked; revoking again is 410", async () => {
    const { org, admin } = await scene("re-2");
    const b = await w.signIn("ai-re-2b");
    await addCoAdmin(admin, org.orgId, b);
    const bea = await w.signIn("ai-re-2c");
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    expect((await admin.post(`/v1/admin/invites/${inv.inviteId}/revoke`)).status).toBe(204);
    expect(await lookup(bea, inv.token)).toEqual(INVALID);
    expect((await noticeKinds(b)).filter((k) => k.startsWith("admin_invite_revoked"))).toEqual([
      "admin_invite_revoked:admin",
    ]);
    expectError(
      await admin.post(`/v1/admin/invites/${inv.inviteId}/revoke`),
      410,
      "invite_invalid",
    );
    expectError(
      await admin.post(`/v1/admin/invites/${inv.inviteId}/reshare`),
      410,
      "invite_invalid",
    );
  });

  it("an invite older than 7 days cannot be reshared or revoked and its link is dead", async () => {
    const { org, admin } = await scene("re-3");
    const bea = await w.signIn("ai-re-3");
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    await w.sql(
      "update app.admin_invite set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = $1",
      [inv.inviteId],
    );
    expect(await lookup(bea, inv.token)).toEqual(INVALID);
    expect((await orgDetail(admin, org.orgId)).openInvites).toEqual([]);
    expectError(
      await admin.post(`/v1/admin/invites/${inv.inviteId}/reshare`),
      410,
      "invite_invalid",
    );
  });
});

describe("confirming or rejecting an acceptance [US2-2, FR-016]", () => {
  it("the admin sees who accepted (name and sign-in e-mail) and what the invite was meant for, then confirms; the new admin has no second step yet", async () => {
    const { org, admin } = await scene("cf-1");
    const bea = await w.signIn("ai-cf-1");
    const inv = await inviteCoAdmin(admin, org.orgId, bea, "Bea Newadmin");
    expectError(
      await admin.get(`/v1/admin/invites/${inv.inviteId}/acceptance`),
      410,
      "invite_invalid",
    ); // not accepted yet
    await bea.post("/v1/admin-invites/accept", { token: inv.token });
    const a = parsed(
      await admin.get(`/v1/admin/invites/${inv.inviteId}/acceptance`),
      200,
      AdminAcceptance,
    );
    expect(a).toMatchObject({
      inviteId: inv.inviteId,
      organization: { id: org.orgId, name: org.orgName },
      inviteeName: "Bea Newadmin",
      intendedContact: { kind: "email", value: bea.email },
      accepter: { firstName: bea.firstName, lastName: bea.lastName, email: bea.email },
    });
    expect(Math.abs(Date.parse(a.expiresAt) - (Date.now() + 7 * DAY_MS))).toBeLessThan(120_000);

    const confirmed = parsed(
      await admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`),
      200,
      OrgDetail,
    );
    const row = confirmed.admins.find((r) => r.adultId === bea.userId);
    expect(row).toMatchObject({
      firstName: bea.firstName,
      lastName: bea.lastName,
      isMe: false,
      secondStep: "not_set_up",
    });
    expect(confirmed.openInvites).toEqual([]);
    expect(confirmed.limits.used).toBe(2); // the invite became the membership: net zero
    // the new admin: tab yes, data no until the second step
    expect((await bea.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(1);
    expectError(await bea.get(`/v1/admin/orgs/${org.orgId}`), 403, "mfa_required");
    expect(await orgAuditCount(w, org.orgId, "admin_invite.confirmed")).toBe(1);
    // the acceptance is spent
    expectError(
      await admin.get(`/v1/admin/invites/${inv.inviteId}/acceptance`),
      410,
      "invite_invalid",
    );
    expectError(
      await admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`),
      410,
      "invite_invalid",
    );
  });

  it("reject: 204, no role, and the link is dead", async () => {
    const { org, admin } = await scene("cf-2");
    const bea = await w.signIn("ai-cf-2");
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    await bea.post("/v1/admin-invites/accept", { token: inv.token });
    expect((await admin.post(`/v1/admin/invites/${inv.inviteId}/reject`)).status).toBe(204);
    expect((await bea.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(0);
    expect(await lookup(bea, inv.token)).toEqual(INVALID);
    expect(
      (await noticeKinds(bea)).filter((k) => k.startsWith("admin_acceptance_rejected")),
    ).toEqual(["admin_acceptance_rejected:subject"]);
    expectError(
      await admin.post(`/v1/admin/invites/${inv.inviteId}/reject`),
      410,
      "invite_invalid",
    );
  });

  it("an acceptance not confirmed within 7 days expires: confirm is 410 and nobody becomes admin", async () => {
    const { org, admin } = await scene("cf-3");
    const bea = await w.signIn("ai-cf-3");
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    await bea.post("/v1/admin-invites/accept", { token: inv.token });
    await w.sql(
      "update app.admin_invite set accepted_at = now() - interval '8 days', acceptance_expires_at = now() - interval '1 day', expires_at = now() + interval '1 day' where id = $1",
      [inv.inviteId],
    );
    expectError(
      await admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`),
      410,
      "invite_invalid",
    );
    expectError(
      await admin.get(`/v1/admin/invites/${inv.inviteId}/acceptance`),
      410,
      "invite_invalid",
    );
    expect((await bea.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(0);
    expect((await orgDetail(admin, org.orgId)).openInvites).toEqual([]);
  });

  it("any other admin can confirm; the confirmation notice reaches the new admin and the other admins", async () => {
    const { org, admin } = await scene("cf-4");
    const second = await w.signIn("ai-cf-4b");
    await addCoAdmin(admin, org.orgId, second);
    await enrollMfa(second);
    const bea = await w.signIn("ai-cf-4c");
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    await bea.post("/v1/admin-invites/accept", { token: inv.token });
    // notices to every current admin, with the confirm target
    for (const who of [admin, second]) {
      const items = parsed(
        await who.get("/v1/notices", { query: { limit: 50 } }),
        200,
        NoticesResponse,
      ).items;
      const n = items.find((i) => i.kind === "admin_acceptance_awaiting_confirmation");
      expect(n?.audience).toBe("admin");
      expect(n?.target).toEqual({
        type: "confirm_admin_acceptance",
        organizationId: org.orgId,
        inviteId: inv.inviteId,
      });
      expect(n?.organizationId).toBe(org.orgId);
      expect(n?.adminInviteId).toBe(inv.inviteId);
    }
    expect((await second.post(`/v1/admin/invites/${inv.inviteId}/confirm`)).status).toBe(200);
  });
});
