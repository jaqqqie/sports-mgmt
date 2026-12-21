// areas: admin
/**
 * [US1-7, T062-G1] The invite lifecycle on an org-wide registrar invite (Jordan Ellis in `officeWorld`): revoke (204, one audit entry,
 * "cancelled the registrar invite for Jordan Ellis"), share again (the old link dies), accept then decline, and an invite that has expired.
 * 006's staff invites and 002's admin invites behave the same way; this pins it for a role with no team.
 */
import { AdminReshareResponse } from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { inviteOffice, officeWorld } from "./_office.js";
import {
  expectError,
  orgActivityItems,
  orgAuditCount,
  parsed,
  staffPageOf,
  tokenFromAdminInviteUrl,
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
  (await a.post("/v1/admin-invites/lookup", { token })).body as { state: string };

describe("[US1-7] registrar invite lifecycle", () => {
  it("revoke: 204, one audit entry, the link is dead, the line says 'cancelled the registrar invite for Jordan Ellis'; a repeat is 410", async () => {
    const sw = await officeWorld(w, "ol-revoke");
    const o = sw.org.orgId;
    const inv = await inviteOffice(sw.admin, o, "registrar", sw.jordan.actor, "Jordan Ellis 2");
    const before = await orgAuditCount(w, o, "admin_invite.revoked");
    expect((await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/revoke`)).status).toBe(204);
    expect(await orgAuditCount(w, o, "admin_invite.revoked")).toBe(before + 1);
    expect(await lookup(sw.jordan.actor, inv.token)).toEqual({ state: "invalid" });
    // the world's own Jordan invite: revoked too, and the activity names him
    expect((await sw.admin.post(`/v1/admin/invites/${sw.jordan.inviteId}/revoke`)).status).toBe(
      204,
    );
    const line = orgActivitySentence((await orgActivityItems(sw.admin, o))[0] as never);
    expect(line).toMatch(/cancelled the registrar invite for Jordan Ellis/);
    expect(line).not.toMatch(/admin/i);
    expectError(
      await sw.admin.post(`/v1/admin/invites/${sw.jordan.inviteId}/revoke`),
      410,
      "invite_invalid",
    );
    expect(await orgAuditCount(w, o, "admin_invite.revoked")).toBe(before + 2);
    expect(
      (await staffPageOf(sw.admin, o)).invites.some((i) => i.inviteId === sw.jordan.inviteId),
    ).toBe(false);
  });

  it("share again: a new link works, the old one stops at once, one reissue entry", async () => {
    const sw = await officeWorld(w, "ol-reshare");
    const o = sw.org.orgId;
    const inv = await inviteOffice(sw.admin, o, "registrar", sw.jordan.actor, "Jordan Ellis 3");
    const out = parsed(
      await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/reshare`),
      200,
      AdminReshareResponse,
    );
    const fresh = tokenFromAdminInviteUrl(out.inviteUrl);
    expect(fresh).not.toBe(inv.token);
    expect(await lookup(sw.jordan.actor, inv.token)).toEqual({ state: "invalid" });
    const lk = await lookup(sw.jordan.actor, fresh);
    expect(lk.state).toBe("valid");
    expect(await orgAuditCount(w, o, "admin_invite.link_reissued")).toBe(1);
  });

  it("decline: a pending invite is declined (204), the link is dead, one entry; after Accept the link is spent, so a later decline is 410 and the person is on staff at once (025)", async () => {
    const sw = await officeWorld(w, "ol-decline");
    const o = sw.org.orgId;
    const jordan = sw.jordan.actor;
    const pending = await inviteOffice(sw.admin, o, "registrar", jordan, "Jordan Ellis 4");
    expect((await jordan.post("/v1/admin-invites/decline", { token: pending.token })).status).toBe(
      204,
    );
    expect(await lookup(jordan, pending.token)).toEqual({ state: "invalid" });
    expect(await orgAuditCount(w, o, "admin_invite.declined")).toBe(1);

    const inv = await inviteOffice(sw.admin, o, "registrar", jordan, "Jordan Ellis 6");
    const acc = await jordan.post("/v1/admin-invites/accept", { token: inv.token });
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    expect(acc.body).toEqual({
      state: "staff",
      teamId: null,
      position: null,
      positionLabel: null,
      headTaken: false,
      noTeam: false,
    });
    expectError(
      await jordan.post("/v1/admin-invites/decline", { token: inv.token }),
      410,
      "invite_invalid",
    );
    expect(await orgAuditCount(w, o, "admin_invite.declined")).toBe(1);
    const page = await staffPageOf(sw.admin, o);
    expect(page.invites.find((i) => i.inviteId === inv.inviteId)).toBeUndefined();
    expect(page.people.some((p) => p.adultId === jordan.userId)).toBe(true);
  });

  it("an invite older than 7 days: the link is dead (looks like any unknown one), accept is 410, share again and revoke are 410", async () => {
    const sw = await officeWorld(w, "ol-expired");
    const o = sw.org.orgId;
    await w.sql(
      "update app.admin_invite set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = $1",
      [sw.jordan.inviteId],
    );
    // Jordan's world invite token isn't kept by the world: use a fresh one aged the same way
    const inv = await inviteOffice(sw.admin, o, "registrar", sw.jordan.actor, "Jordan Ellis 5");
    await w.sql(
      "update app.admin_invite set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = $1",
      [inv.inviteId],
    );
    expect(await lookup(sw.jordan.actor, inv.token)).toEqual({ state: "invalid" });
    expectError(
      await sw.jordan.actor.post("/v1/admin-invites/accept", { token: inv.token }),
      410,
      "invite_invalid",
    );
    expectError(
      await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/reshare`),
      410,
      "invite_invalid",
    );
    expectError(
      await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/revoke`),
      410,
      "invite_invalid",
    );
    // expired rows leave the Staff page
    expect((await staffPageOf(sw.admin, o)).invites.some((i) => i.inviteId === inv.inviteId)).toBe(
      false,
    );
  });
});
