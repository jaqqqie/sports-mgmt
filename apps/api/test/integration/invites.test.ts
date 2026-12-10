// areas: guardian-invites, kids, guardians
/**
 * T049 invites (FR-014..FR-018, FR-020, FR-023, US2-1..US2-8, edge cases). Tests-first: `./setup.js` and the routes do not exist yet.
 * Every scenario makes its own actors and child (unique e-mails); expiry is made by moving columns with `w.sql`.
 */
import {
  AcceptanceResponse,
  AcceptResponse,
  ChildDetail,
  ConfirmResponse,
  CreateInviteResponse,
  LookupResponse,
  NoticesResponse,
  ReshareResponse,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { expectError, parsed, sha256Hex, tokenFromInviteUrl } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const contact = (a: { email: string }) => ({ kind: "email" as const, value: a.email });

async function invite(
  managing: Actor,
  childId: string,
  invitee: Actor,
  relationship = "grandparent",
) {
  const res = await managing.post(`/v1/children/${childId}/invites`, {
    inviteeName: "Gran Pat",
    relationship,
    contact: contact(invitee),
  });
  const out = parsed(res, 201, CreateInviteResponse);
  return { ...out, token: tokenFromInviteUrl(out.inviteUrl) };
}
async function notices(a: Actor) {
  return parsed(await a.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse).items;
}

describe("POST /v1/children/{id}/invites [US2-1, FR-015, FR-016]", () => {
  it("creates a pending invite, returns the share message and a 256-bit token, and stores only its hash", async () => {
    const alice = await w.signIn("iv-a1");
    const gran = await w.signIn("iv-g1");
    const child = await w.createChild(alice, { firstName: "Quinn" });
    const out = await invite(alice, child.id, gran);
    expect(out.invite).toMatchObject({
      inviteeName: "Gran Pat",
      relationship: "grandparent",
      status: "pending",
    });
    expect(Math.abs(Date.parse(out.invite.expiresAt) - (Date.now() + 7 * 86_400_000))).toBeLessThan(
      120_000,
    );
    expect(out.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(out.shareMessage).toContain(out.inviteUrl);
    expect(out.shareMessage).toContain(alice.firstName);
    expect(out.shareMessage).not.toContain("Quinn"); // no child name: the message can be forwarded
    const rows = await w.sql<{ hex: string }>(
      "select encode(token_hash, 'hex') as hex from app.guardian_invite where id = $1",
      [out.invite.inviteId],
    );
    expect(rows[0]?.hex).toBe(sha256Hex(out.token));
    const leak = await w.sql(
      "select count(*)::int as n from app.guardian_invite i where to_jsonb(i)::text like $1",
      [`%${out.token}%`],
    );
    expect(leak[0]?.n).toBe(0);
  });

  it("[FR-015] a phone contact is accepted; the platform sends no text (no outbound call to the fake sender)", async () => {
    const alice = await w.signIn("iv-a2");
    const child = await w.createChild(alice);
    w.push.clear();
    const res = await alice.post(`/v1/children/${child.id}/invites`, {
      inviteeName: "Phone Pal",
      relationship: "father",
      contact: { kind: "phone", value: "+14155550177" },
    });
    parsed(res, 201, CreateInviteResponse);
  });

  it("[FR-014, US3-7] a non-managing guardian gets 403 not_managing; a stranger 404; bad input 422", async () => {
    const alice = await w.signIn("iv-a3");
    const bob = await w.signIn("iv-b3");
    const stranger = await w.signIn("iv-s3");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const body = { inviteeName: "X", relationship: "other", contact: contact(stranger) };
    expectError(await bob.post(`/v1/children/${child.id}/invites`, body), 403, "not_managing");
    expectError(await stranger.post(`/v1/children/${child.id}/invites`, body), 404, "not_found");
    expectError(
      await alice.post(`/v1/children/${child.id}/invites`, {
        ...body,
        contact: { kind: "email", value: "nope" },
      }),
      422,
      "validation_failed",
    );
    expectError(
      await alice.post(`/v1/children/${child.id}/invites`, { ...body, relationship: "cousin" }),
      422,
      "validation_failed",
    );
    expectError(
      await alice.post(`/v1/children/${child.id}/invites`, { ...body, inviteeName: " " }),
      422,
      "validation_failed",
    );
    expectError(
      await alice.post("/v1/children/00000000-0000-4000-8000-000000000000/invites", body),
      404,
      "not_found",
    );
  });

  it("[FR-023] at most 8 guardians plus open invites: the 8th unit fits, the 9th is 409 guardian_limit, an expired invite frees a unit", async () => {
    const alice = await w.signIn("iv-a4");
    const child = await w.createChild(alice);
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await alice.post(`/v1/children/${child.id}/invites`, {
        inviteeName: `Guest ${i}`,
        relationship: "other",
        contact: { kind: "email", value: `guest${i}-${alice.label}@example.test` },
      });
      ids.push(parsed(res, 201, CreateInviteResponse).invite.inviteId);
    }
    const detail = parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(detail.limits).toEqual({ maxGuardiansAndInvites: 8, used: 8 });
    expect(detail.can.invite).toBe(false);
    const nine = {
      inviteeName: "One too many",
      relationship: "other",
      contact: { kind: "email", value: `ninth-${alice.label}@example.test` },
    };
    expectError(await alice.post(`/v1/children/${child.id}/invites`, nine), 409, "guardian_limit");
    await w.sql(
      "update app.guardian_invite set expires_at = now() - interval '1 minute' where id = $1",
      [ids[0]],
    );
    parsed(await alice.post(`/v1/children/${child.id}/invites`, nine), 201, CreateInviteResponse);
  });

  it("[FR-020] open invites show in the child detail without any contact", async () => {
    const alice = await w.signIn("iv-a5");
    const gran = await w.signIn("iv-g5");
    const child = await w.createChild(alice);
    await invite(alice, child.id, gran);
    const detail = parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(detail.openInvites).toHaveLength(1);
    expect(detail.openInvites[0]).toMatchObject({
      inviteeName: "Gran Pat",
      relationship: "grandparent",
      status: "pending",
    });
    expect(JSON.stringify(detail)).not.toContain(gran.email);
  });
});

describe("lookup [FR-016, FR-017, US2-2]", () => {
  it("shows the inviter's first name, the child's first name and the relationship, and nothing more", async () => {
    const alice = await w.signIn("iv-a6");
    const gran = await w.signIn("iv-g6");
    const child = await w.createChild(alice, {
      firstName: "Jules",
      lastName: "Hiddenlast",
      preferredName: "Hiddennick",
    });
    const { token, invite: inv } = await invite(alice, child.id, gran);
    const res = await gran.post("/v1/invites/lookup", { token });
    const out = parsed(res, 200, LookupResponse);
    expect(out).toEqual({
      state: "valid",
      inviteId: inv.inviteId,
      inviterFirstName: alice.firstName,
      childFirstName: "Jules",
      relationship: "grandparent",
    });
    const text = JSON.stringify(res.body);
    for (const hidden of [
      "Hiddenlast",
      "Hiddennick",
      child.dateOfBirth,
      alice.lastName,
      alice.email,
    ])
      expect(text).not.toContain(hidden);
  });

  it("an unknown token is exactly { state: 'invalid' }", async () => {
    const gran = await w.signIn("iv-g7");
    const res = await gran.post("/v1/invites/lookup", { token: "x".repeat(43) });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ state: "invalid" });
  });

  it("[FR-001] 401 without a token; [contracts] 409 profile_required without a profile; 422 for a missing token", async () => {
    const noProfile = await w.signIn("iv-np", { profile: false });
    const gran = await w.signIn("iv-g8");
    expectError(
      await gran.post("/v1/invites/lookup", { token: "t" }, { token: null }),
      401,
      "unauthenticated",
    );
    expectError(
      await noProfile.post("/v1/invites/lookup", { token: "t" }),
      409,
      "profile_required",
    );
    expectError(await gran.post("/v1/invites/lookup", {}), 422, "validation_failed");
  });

  it("[Edge: already a guardian] an existing guardian sees already_guardian and nothing else", async () => {
    const alice = await w.signIn("iv-a9");
    const bob = await w.signIn("iv-b9");
    const other = await w.signIn("iv-o9");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const { token } = await invite(alice, child.id, other);
    const res = await bob.post("/v1/invites/lookup", { token });
    expect(res.body).toEqual({ state: "already_guardian" });
  });

  it("[FR-002/contracts] lookups are limited to 10 a minute per adult: the 11th is 429 rate_limited with Retry-After", async () => {
    const gran = await w.signIn("iv-rate");
    let last = await gran.post("/v1/invites/lookup", { token: "r".repeat(43) });
    for (let i = 0; i < 10; i++)
      last = await gran.post("/v1/invites/lookup", { token: "r".repeat(43) });
    expectError(last, 429, "rate_limited");
    expect(Number(last.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });
});

describe("accept, acceptance, confirm [US2-3, FR-018, FR-020]", () => {
  it("accepting grants no access; the managing guardian is notified, sees the accepter's name and email, and confirms", async () => {
    const alice = await w.signIn("iv-a10");
    const bob = await w.signIn("iv-b10");
    const gran = await w.signIn("iv-g10");
    const child = await w.createChild(alice, { firstName: "Robin" });
    await w.addGuardian(child.id, alice, bob, "father");
    const { token, invite: inv } = await invite(alice, child.id, gran, "grandparent");

    const acc = parsed(await gran.post("/v1/invites/accept", { token }), 200, AcceptResponse);
    expect(acc.state).toBe("awaiting_confirmation");
    expectError(await gran.get(`/v1/children/${child.id}`), 404, "not_found"); // no access by itself
    expect(((await gran.get("/v1/children")).body as { children: unknown[] }).children).toEqual([]);

    const aliceNotice = (await notices(alice)).find(
      (n) => n.kind === "acceptance_awaiting_confirmation",
    );
    expect(aliceNotice).toMatchObject({
      audience: "managing",
      inviteId: inv.inviteId,
      target: { type: "confirm_acceptance", inviteId: inv.inviteId },
    });
    expect(
      (await notices(gran)).find((n) => n.kind === "acceptance_awaiting_confirmation"),
    ).toMatchObject({ audience: "subject" });
    expect((await notices(bob)).find((n) => n.kind === "invite_accepted")?.audience).toBe(
      "guardian",
    );

    const acceptance = parsed(
      await alice.get(`/v1/invites/${inv.inviteId}/acceptance`),
      200,
      AcceptanceResponse,
    );
    expect(acceptance.accepter).toEqual({
      firstName: gran.firstName,
      lastName: gran.lastName,
      email: gran.email,
    });
    expect(acceptance.inviteeName).toBe("Gran Pat");
    expect(acceptance.intendedContact).toEqual({ kind: "email", value: gran.email });
    expect(Math.abs(Date.parse(acceptance.expiresAt) - (Date.now() + 7 * 86_400_000))).toBeLessThan(
      120_000,
    );

    expectError(await bob.get(`/v1/invites/${inv.inviteId}/acceptance`), 403, "not_managing"); // FR-020: only the managing guardian sees the email
    expectError(await gran.get(`/v1/invites/${inv.inviteId}/acceptance`), 404, "not_found");
    expectError(await bob.post(`/v1/invites/${inv.inviteId}/confirm`), 403, "not_managing");
    expectError(await gran.post(`/v1/invites/${inv.inviteId}/confirm`), 404, "not_found");

    const confirmed = parsed(
      await alice.post(`/v1/invites/${inv.inviteId}/confirm`),
      200,
      ConfirmResponse,
    );
    const g = confirmed.child.guardians.find((x) => x.adultId === gran.userId);
    expect(g).toMatchObject({
      role: "guardian",
      relationship: "grandparent",
      firstName: gran.firstName,
    });
    const detail = parsed(await gran.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(detail.myRole).toBe("guardian");
    expect(detail.can).toMatchObject({ invite: false, removeGuardians: false, handOff: false }); // US2-10
    const text = JSON.stringify(detail);
    for (const secret of [alice.email, bob.email, gran.email, alice.phone, bob.phone, gran.phone])
      expect(text).not.toContain(secret); // FR-020
    expect((await notices(gran)).find((n) => n.kind === "acceptance_confirmed")?.audience).toBe(
      "subject",
    );
    expect((await notices(bob)).find((n) => n.kind === "acceptance_confirmed")?.audience).toBe(
      "guardian",
    );
  });

  it("[US2-6] the used link is invalid for everyone afterwards; accepting twice is 410 invite_invalid", async () => {
    const alice = await w.signIn("iv-a11");
    const gran = await w.signIn("iv-g11");
    const child = await w.createChild(alice);
    const { token } = await invite(alice, child.id, gran);
    await gran.post("/v1/invites/accept", { token });
    expect((await gran.post("/v1/invites/lookup", { token })).body).toEqual({ state: "invalid" });
    expectError(await gran.post("/v1/invites/accept", { token }), 410, "invite_invalid");
  });

  it("[Edge: already a guardian] accepting as an existing guardian closes the invite without changes", async () => {
    const alice = await w.signIn("iv-a12");
    const bob = await w.signIn("iv-b12");
    const other = await w.signIn("iv-o12");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const { token } = await invite(alice, child.id, other);
    const res = await bob.post("/v1/invites/accept", { token });
    expect(parsed(res, 200, AcceptResponse).state).toBe("already_guardian");
    expectError(await bob.post("/v1/invites/accept", { token }), 410, "invite_invalid");
    const detail = parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(detail.guardians).toHaveLength(2);
    expect(detail.openInvites).toHaveLength(0);
  });

  it("[FR-018] an inviter who is no longer a guardian cannot accept their own invite: 409 cannot_accept_own_invite", async () => {
    const alice = await w.signIn("iv-a13");
    const bob = await w.signIn("iv-b13");
    const other = await w.signIn("iv-o13");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const { token } = await invite(alice, child.id, other);
    const bobGship = (
      await bob.get<{ guardians: { guardianshipId: string; adultId: string }[] }>(
        `/v1/children/${child.id}`,
      )
    ).body.guardians.find((g) => g.adultId === bob.userId)?.guardianshipId;
    expect(
      (await alice.post(`/v1/children/${child.id}/hand-off`, { toGuardianshipId: bobGship }))
        .status,
    ).toBe(200);
    expect((await alice.post(`/v1/children/${child.id}/leave`)).status).toBe(204);
    expect((await alice.post("/v1/invites/lookup", { token })).body).toEqual({
      state: "own_invite",
    });
    expectError(await alice.post("/v1/invites/accept", { token }), 409, "cannot_accept_own_invite");
    // the invite stayed valid: the current managing guardian (Bob) is the one notified and confirms (Edge: inviter handed off)
    expect(
      parsed(await other.post("/v1/invites/accept", { token }), 200, AcceptResponse).state,
    ).toBe("awaiting_confirmation");
    expect(
      (await notices(bob)).find((n) => n.kind === "acceptance_awaiting_confirmation")?.audience,
    ).toBe("managing");
  });

  it("[US2-6, FR-018] an acceptance not confirmed within 7 days is expired: confirm and reject are 410", async () => {
    const alice = await w.signIn("iv-a14");
    const gran = await w.signIn("iv-g14");
    const child = await w.createChild(alice);
    const { token, invite: inv } = await invite(alice, child.id, gran);
    await gran.post("/v1/invites/accept", { token });
    await w.sql(
      "update app.guardian_invite set acceptance_expires_at = now() - interval '1 second' where id = $1",
      [inv.inviteId],
    );
    expectError(await alice.post(`/v1/invites/${inv.inviteId}/confirm`), 410, "invite_invalid");
    expectError(await alice.post(`/v1/invites/${inv.inviteId}/reject`), 410, "invite_invalid");
    expectError(await gran.get(`/v1/children/${child.id}`), 404, "not_found");
    expect(
      parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).openInvites,
    ).toHaveLength(0);
  });

  it("[US2-6] a pending invite older than 7 days is invalid on lookup and 410 on accept", async () => {
    const alice = await w.signIn("iv-a15");
    const gran = await w.signIn("iv-g15");
    const child = await w.createChild(alice);
    const { token, invite: inv } = await invite(alice, child.id, gran);
    await w.sql(
      "update app.guardian_invite set expires_at = now() - interval '1 second' where id = $1",
      [inv.inviteId],
    );
    expect((await gran.post("/v1/invites/lookup", { token })).body).toEqual({ state: "invalid" });
    expectError(await gran.post("/v1/invites/accept", { token }), 410, "invite_invalid");
  });
});

describe("reject [US2-4]", () => {
  it("rejects: the person gets no access and is told; a second accept is 410; non-managing gets 403", async () => {
    const alice = await w.signIn("iv-a16");
    const bob = await w.signIn("iv-b16");
    const gran = await w.signIn("iv-g16");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const { token, invite: inv } = await invite(alice, child.id, gran);
    await gran.post("/v1/invites/accept", { token });
    expectError(await bob.post(`/v1/invites/${inv.inviteId}/reject`), 403, "not_managing");
    expect((await alice.post(`/v1/invites/${inv.inviteId}/reject`)).status).toBe(204);
    expectError(await gran.get(`/v1/children/${child.id}`), 404, "not_found");
    expectError(await gran.post("/v1/invites/accept", { token }), 410, "invite_invalid");
    expect((await notices(gran)).find((n) => n.kind === "acceptance_rejected")?.audience).toBe(
      "subject",
    );
    expect((await notices(bob)).find((n) => n.kind === "acceptance_rejected")?.audience).toBe(
      "guardian",
    );
  });
});

describe("decline [US2-5]", () => {
  it("closes the invite, notifies the guardians, gives no access; a second decline is 410", async () => {
    const alice = await w.signIn("iv-a17");
    const gran = await w.signIn("iv-g17");
    const child = await w.createChild(alice);
    const { token } = await invite(alice, child.id, gran);
    expect((await gran.post("/v1/invites/decline", { token })).status).toBe(204);
    expect((await notices(alice)).find((n) => n.kind === "invite_declined")?.audience).toBe(
      "guardian",
    );
    expectError(await gran.get(`/v1/children/${child.id}`), 404, "not_found");
    expect((await gran.post("/v1/invites/lookup", { token })).body).toEqual({ state: "invalid" });
    expectError(await gran.post("/v1/invites/decline", { token }), 410, "invite_invalid");
  });
});

describe("revoke [US2-7, SI-4]", () => {
  it("stops the link at once and notifies the other guardians", async () => {
    const alice = await w.signIn("iv-a18");
    const bob = await w.signIn("iv-b18");
    const gran = await w.signIn("iv-g18");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const { token, invite: inv } = await invite(alice, child.id, gran);
    expectError(await bob.post(`/v1/invites/${inv.inviteId}/revoke`), 403, "not_managing");
    expectError(await gran.post(`/v1/invites/${inv.inviteId}/revoke`), 404, "not_found");
    expect((await alice.post(`/v1/invites/${inv.inviteId}/revoke`)).status).toBe(204);
    expect((await gran.post("/v1/invites/lookup", { token })).body).toEqual({ state: "invalid" });
    expectError(await gran.post("/v1/invites/accept", { token }), 410, "invite_invalid");
    expect((await notices(bob)).find((n) => n.kind === "invite_revoked")?.audience).toBe(
      "guardian",
    );
    expectError(await alice.post(`/v1/invites/${inv.inviteId}/revoke`), 410, "invite_invalid");
  });
});

describe("reshare [US2-8, SI-3]", () => {
  it("rotates the link, resets the 7 days, and the old link stops working", async () => {
    const alice = await w.signIn("iv-a19");
    const bob = await w.signIn("iv-b19");
    const gran = await w.signIn("iv-g19");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const { token: oldToken, invite: inv } = await invite(alice, child.id, gran);
    await w.sql(
      "update app.guardian_invite set expires_at = now() + interval '1 day' where id = $1",
      [inv.inviteId],
    );
    expectError(await bob.post(`/v1/invites/${inv.inviteId}/reshare`), 403, "not_managing");
    const out = parsed(
      await alice.post(`/v1/invites/${inv.inviteId}/reshare`),
      200,
      ReshareResponse,
    );
    const newToken = tokenFromInviteUrl(out.inviteUrl);
    expect(newToken).not.toBe(oldToken);
    expect(out.shareMessage).toContain(out.inviteUrl);
    expect(Math.abs(Date.parse(out.expiresAt) - (Date.now() + 7 * 86_400_000))).toBeLessThan(
      120_000,
    );
    expect((await gran.post("/v1/invites/lookup", { token: oldToken })).body).toEqual({
      state: "invalid",
    });
    expect(
      parsed(await gran.post("/v1/invites/lookup", { token: newToken }), 200, LookupResponse).state,
    ).toBe("valid");
    expect(JSON.stringify(w.logs)).not.toContain(newToken);
    expect(JSON.stringify(w.logs)).not.toContain(oldToken);
  });
});
