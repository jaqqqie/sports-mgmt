// areas: guardian-invites, admin, staff
/**
 * 025 (specs/025-invite-accept-no-approval): accepting an invite takes effect at once, and only a person signed in
 * with the invited email can look up, accept or decline it. One section per invite family (guardian, org admin,
 * office role, team role, operator first admin, league admin), each through the public API against the real stack:
 *
 *   - the invited address accepts and has access at once, nobody else acting (FR-001, FR-002, SC-001);
 *   - another signed-in address: lookup says wrong address with only the masked email, accept and decline answer
 *     403 invite_wrong_address, and the invite is still usable by the right address (FR-003, FR-004, SC-002);
 *   - an invite with no email (a legacy phone invite): lookup `no_email`, accept and decline 410 invite_no_email
 *     (FR-006). The creators now refuse a phone, so the row is made by rewriting the contact as the owner;
 *   - exactly the notices (FR-008) and the one audit entry (FR-009, SC-004);
 *   - the head place taken and the archived team (FR-010); the six removed routes answer 404; spike S1: a password
 *     sign-up for an invited address that has no account yet gets no session (research R2).
 *
 * Expected values come from specs/025-invite-accept-no-approval/contracts/api.md §3, §4, §7 and data-model §7.
 */
import { randomBytes } from "node:crypto";
import {
  AcceptResponse,
  AdminInviteAcceptResponse,
  AdminInviteLookupResponse,
  ChildDetail,
  CreateInviteResponse,
  LookupResponse,
  NeedsYouResponse,
  NoticesResponse,
  OrgsResponse,
} from "@sm/contracts";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { operatorLeagueInvite } from "./_league-util.js";
import { emailsTo, readEmail } from "./_mailpit.js";
import { inviteOffice, memberOf } from "./_office.js";
import {
  acceptAs,
  createOrg,
  expectError,
  inviteCoAdmin,
  inviteCoach,
  noticeKinds,
  operatorInvite,
  parsed,
  setUpFirstAdmin,
  staffWorld,
  tokenFromInviteUrl,
} from "./_util.js";
import { authOptions, createWorld, readStackEnv } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const membershipCount = async (orgId: string, adultId: string) =>
  (
    await w.sql<{ n: number }>(
      "select count(*)::int as n from app.membership where organization_id = $1 and adult_id = $2 and status = 'active'",
      [orgId, adultId],
    )
  )[0]?.n;

const rand = () => randomBytes(4).toString("hex");
/** The mask of data-model R3: first character, three U+2022 bullets, "@", the whole domain. */
const mask = (email: string) => `${email.slice(0, 1)}\u2022\u2022\u2022@${email.split("@")[1]}`;

const guardianLookup = async (a: Actor, token: string) =>
  parsed(await a.post("/v1/invites/lookup", { token }), 200, LookupResponse);
const orgLookup = async (a: Actor, token: string) =>
  parsed(await a.post("/v1/admin-invites/lookup", { token }), 200, AdminInviteLookupResponse);
const acceptOrg = async (a: Actor, token: string) =>
  parsed(await a.post("/v1/admin-invites/accept", { token }), 200, AdminInviteAcceptResponse);

async function notices(a: Actor) {
  const res = parsed(await a.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse);
  return [...(res.pinned ?? []), ...res.items];
}
/** The notices about an acceptance, as `kind:audience`, sorted. */
async function acceptanceKinds(a: Actor): Promise<string[]> {
  return (await noticeKinds(a))
    .filter((k) =>
      /^(acceptance_|admin_acceptance_|invite_accepted|staff_confirmed|staff_invite|possible_duplicate|admin_joined)/.test(
        k,
      ),
    )
    .sort();
}
const everyKind = async (a: Actor) => (await noticeKinds(a)).join(" ");

const auditActions = async (inviteId: string) =>
  (
    await w.sql<{ action: string }>(
      "select action from audit.entry where invite_id = $1 order by id",
      [inviteId],
    )
  ).map((r) => r.action);

/**
 * Turn an invite's contact into a legacy phone number (FR-006). The creators refuse a phone now and a NOT VALID
 * check on the contact tables refuses it too, so the check is dropped for this one write and put back.
 */
async function makePhoneOnly(
  table: "guardian_invite_contact" | "admin_invite_contact" | "league_invite_contact",
  inviteId: string,
) {
  await w.sql(`alter table app.${table} drop constraint if exists ${table}_email_only`);
  try {
    await w.sql(
      `update app.${table} set contact_kind = 'phone', contact_value = $2 where invite_id = $1`,
      [inviteId, `+1415555${String(1000 + Math.floor(Math.random() * 8999))}`],
    );
  } finally {
    await w.sql(
      `alter table app.${table} add constraint ${table}_email_only check (contact_kind = 'email') not valid`,
    );
  }
}

/** Put `assignmentId` in the head place behind the triggers (a pending head invite would refuse it through a command). */
async function promoteToHead(assignmentId: string) {
  await w.sql("alter table app.team_assignment disable trigger user");
  try {
    await w.sql("update app.team_assignment set position = 'head' where id = $1", [assignmentId]);
  } finally {
    await w.sql("alter table app.team_assignment enable trigger user");
  }
}

async function guardianInvite(managing: Actor, childId: string, contactValue: string) {
  const out = parsed(
    await managing.post(`/v1/children/${childId}/invites`, {
      inviteeName: "Gran Pat",
      relationship: "grandparent",
      contact: { kind: "email", value: contactValue },
    }),
    201,
    CreateInviteResponse,
  );
  return { ...out, token: tokenFromInviteUrl(out.inviteUrl) };
}

describe("guardian invites [FR-001, FR-003, FR-004, FR-008, FR-009, SC-001, SC-002, SC-004; US1-AS1..AS6]", () => {
  it("[US1-AS1, US1-AS5, SC-001] the invited address, in other capitals, accepts and reads the child at once", async () => {
    const alice = await w.signIn(`ia-a1-${rand()}`);
    const gran = await w.signIn(`ia-g1-${rand()}`);
    const child = await w.createChild(alice);
    const inv = await guardianInvite(alice, child.id, gran.email.toUpperCase());
    expectError(await gran.get(`/v1/children/${child.id}`), 404, "not_found");
    expect(await guardianLookup(gran, inv.token)).toMatchObject({
      state: "valid",
      relationship: "grandparent",
    });
    expect(
      parsed(await gran.post("/v1/invites/accept", { token: inv.token }), 200, AcceptResponse),
    ).toEqual({ state: "guardian", childId: child.id });
    const detail = parsed(await gran.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(detail.guardians.map((g) => g.adultId)).toContain(gran.userId);
    expect(detail.openInvites).toEqual([]);
  });

  it("[FR-004, SC-002, US1-AS2] another address sees only the mask; accept and decline are 403; nothing is used up; the right address still accepts", async () => {
    const alice = await w.signIn(`ia-a2-${rand()}`);
    const gran = await w.signIn(`ia-g2-${rand()}`);
    const other = await w.signIn(`ia-o2-${rand()}`);
    const child = await w.createChild(alice, { firstName: "Hiddenkid" });
    // the stranger is a guardian of another child, to show it changes nothing
    await w.createChild(other, { firstName: "Elsewhere" });
    const inv = await guardianInvite(alice, child.id, gran.email);
    const res = await other.post("/v1/invites/lookup", { token: inv.token });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ state: "wrong_address", maskedEmail: mask(gran.email) });
    for (const hidden of ["Hiddenkid", alice.firstName, "grandparent", inv.invite.inviteId])
      expect(JSON.stringify(res.body)).not.toContain(hidden);
    expectError(
      await other.post("/v1/invites/accept", { token: inv.token }),
      403,
      "invite_wrong_address",
    );
    expectError(
      await other.post("/v1/invites/decline", { token: inv.token }),
      403,
      "invite_wrong_address",
    );
    expectError(await other.get(`/v1/children/${child.id}`), 404, "not_found");
    expect(await everyKind(alice)).not.toContain("invite_declined");
    expect(await auditActions(inv.invite.inviteId)).toEqual(["invite.created"]);
    expect((await guardianLookup(gran, inv.token)).state).toBe("valid");
    expect(
      parsed(await gran.post("/v1/invites/accept", { token: inv.token }), 200, AcceptResponse)
        .state,
    ).toBe("guardian");
  });

  it("[contracts §1 order] the address is compared before 'already a guardian': an existing guardian with another address gets wrong_address", async () => {
    const alice = await w.signIn(`ia-a3-${rand()}`);
    const bob = await w.signIn(`ia-b3-${rand()}`);
    const gran = await w.signIn(`ia-g3-${rand()}`);
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const inv = await guardianInvite(alice, child.id, gran.email);
    expect((await guardianLookup(bob, inv.token)).state).toBe("wrong_address");
    expectError(
      await bob.post("/v1/invites/accept", { token: inv.token }),
      403,
      "invite_wrong_address",
    );
    // and the right address that is already a guardian is closed as today
    const dup = await guardianInvite(alice, child.id, bob.email);
    expect((await guardianLookup(bob, dup.token)).state).toBe("already_guardian");
    expect(
      parsed(await bob.post("/v1/invites/accept", { token: dup.token }), 200, AcceptResponse),
    ).toEqual({ state: "already_guardian" });
  });

  it("[FR-008, FR-009, SC-004, US1-AS3] one accept: one audit entry, the accepter's notice, a notice for every other guardian, and nothing waiting", async () => {
    const alice = await w.signIn(`ia-a4-${rand()}`);
    const bob = await w.signIn(`ia-b4-${rand()}`);
    const gran = await w.signIn(`ia-g4-${rand()}`);
    const child = await w.createChild(alice, { firstName: "Joinedkid" });
    await w.addGuardian(child.id, alice, bob, "father");
    const inv = await guardianInvite(alice, child.id, gran.email);
    const before = { alice: await acceptanceKinds(alice), bob: await acceptanceKinds(bob) };
    await gran.post("/v1/invites/accept", { token: inv.token });
    // the audit trail: the invite was created, then confirmed by the accepter, and nothing else
    expect(await auditActions(inv.invite.inviteId)).toEqual(["invite.created", "invite.confirmed"]);
    const entry = await w.sql<{ actor: string; subject: string }>(
      "select actor_adult_id::text as actor, subject_adult_id::text as subject from audit.entry where invite_id = $1 and action = 'invite.confirmed'",
      [inv.invite.inviteId],
    );
    expect(entry).toEqual([{ actor: gran.userId, subject: gran.userId }]);
    // the notices
    expect(await acceptanceKinds(gran)).toEqual(["acceptance_confirmed:subject"]);
    // each count goes up by exactly one (bob's own join already left one of the same kind)
    const count = (kinds: string[]) =>
      kinds.filter((k) => k === "acceptance_confirmed:guardian").length;
    expect(count(await acceptanceKinds(alice))).toBe(count(before.alice) + 1);
    expect(count(await acceptanceKinds(bob))).toBe(count(before.bob) + 1);
    const aliceNotice = (await notices(alice)).find(
      (n) => n.kind === "acceptance_confirmed" && n.childId === child.id,
    );
    expect(aliceNotice?.params).toMatchObject({
      actorName: `${gran.firstName} ${gran.lastName}`,
      subjectName: `${gran.firstName} ${gran.lastName}`,
      relationship: "grandparent",
      childFirstName: "Joinedkid",
    });
    for (const a of [alice, bob, gran])
      expect(await everyKind(a)).not.toMatch(/awaiting_confirmation|invite_accepted/);
    // Home "Needs you" has nothing to confirm
    expect(
      JSON.stringify(parsed(await alice.get("/v1/family/needs-you"), 200, NeedsYouResponse)),
    ).not.toMatch(/confirm/i);
  });

  it("[US1-AS6] the possible-duplicate notice is sent at accept", async () => {
    const alice = await w.signIn(`ia-a5-${rand()}`);
    const dupe = await w.signIn(`ia-d5-${rand()}`);
    const same = { firstName: "Dupkid", lastName: "Twin", dateOfBirth: "2018-04-05" };
    const child = await w.createChild(alice, same);
    await w.createChild(dupe, same);
    const inv = await guardianInvite(alice, child.id, dupe.email);
    expect(await acceptanceKinds(dupe)).toEqual([]);
    await dupe.post("/v1/invites/accept", { token: inv.token });
    expect(await acceptanceKinds(dupe)).toEqual([
      "acceptance_confirmed:subject",
      "possible_duplicate_child:guardian",
    ]);
  });

  it("[FR-006] a legacy phone invite: lookup says no_email to everyone, accept and decline are 410 invite_no_email, the invite stays", async () => {
    const alice = await w.signIn(`ia-a6-${rand()}`);
    const gran = await w.signIn(`ia-g6-${rand()}`);
    const other = await w.signIn(`ia-o6-${rand()}`);
    const child = await w.createChild(alice);
    const inv = await guardianInvite(alice, child.id, gran.email);
    await makePhoneOnly("guardian_invite_contact", inv.invite.inviteId);
    for (const who of [gran, other])
      expect(await guardianLookup(who, inv.token)).toEqual({ state: "no_email" });
    for (const who of [gran, other]) {
      expectError(
        await who.post("/v1/invites/accept", { token: inv.token }),
        410,
        "invite_no_email",
      );
      expectError(
        await who.post("/v1/invites/decline", { token: inv.token }),
        410,
        "invite_no_email",
      );
    }
    expectError(await gran.get(`/v1/children/${child.id}`), 404, "not_found");
    expect(await auditActions(inv.invite.inviteId)).toEqual(["invite.created"]);
    const open = parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).openInvites;
    expect(open.map((o) => o.inviteId)).toEqual([inv.invite.inviteId]);
  });

  it("[FR-005] a phone number cannot be invited (422), and the inviter's own link is her own invite", async () => {
    const alice = await w.signIn(`ia-a7-${rand()}`);
    const child = await w.createChild(alice);
    expectError(
      await alice.post(`/v1/children/${child.id}/invites`, {
        inviteeName: "Phone Pal",
        relationship: "other",
        contact: { kind: "phone", value: "+14155550177" },
      }),
      422,
      "validation_failed",
    );
    const inv = await guardianInvite(alice, child.id, `own-${rand()}@example.test`);
    expect(await guardianLookup(alice, inv.token)).toEqual({ state: "own_invite" });
    expectError(
      await alice.post("/v1/invites/accept", { token: inv.token }),
      409,
      "cannot_accept_own_invite",
    );
  });

  it("[data-model §3, FR-001] at the limit of 8 an accept is net zero: 8 counted before, 8 after", async () => {
    const alice = await w.signIn(`ia-a8-${rand()}`);
    const child = await w.createChild(alice);
    for (let i = 0; i < 6; i++) {
      const g = await w.signIn(`ia-l8${i}-${rand()}`);
      await w.addGuardian(child.id, alice, g, "other");
    }
    const gran = await w.signIn(`ia-g8-${rand()}`);
    const inv = await guardianInvite(alice, child.id, gran.email); // 1 + 6 guardians + this invite = 8
    const before = parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(before.limits.used).toBe(8);
    expect(
      parsed(await gran.post("/v1/invites/accept", { token: inv.token }), 200, AcceptResponse)
        .state,
    ).toBe("guardian");
    const after = parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(after.limits.used).toBe(8);
    expect(after.guardians).toHaveLength(8);
  });

  it("[FR-004] a declined invite is closed by the invited address only; the right address can decline", async () => {
    const alice = await w.signIn(`ia-a9-${rand()}`);
    const gran = await w.signIn(`ia-g9-${rand()}`);
    const child = await w.createChild(alice);
    const inv = await guardianInvite(alice, child.id, gran.email);
    expect((await gran.post("/v1/invites/decline", { token: inv.token })).status).toBe(204);
    expectError(await gran.post("/v1/invites/accept", { token: inv.token }), 410, "invite_invalid");
    expect(await auditActions(inv.invite.inviteId)).toEqual(["invite.created", "invite.declined"]);
  });

  it("[FR-012, US1-AS4] the managing guardian removes a guardian who joined this way", async () => {
    const alice = await w.signIn(`ia-aa-${rand()}`);
    const gran = await w.signIn(`ia-ga-${rand()}`);
    const child = await w.createChild(alice);
    const inv = await guardianInvite(alice, child.id, gran.email);
    await gran.post("/v1/invites/accept", { token: inv.token });
    const detail = parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail);
    const g = detail.guardians.find((x) => x.adultId === gran.userId);
    expect(g).toBeDefined();
    expect(
      (await alice.post(`/v1/children/${child.id}/guardians/${g?.guardianshipId}/remove`)).status,
    ).toBe(204);
    expectError(await gran.get(`/v1/children/${child.id}`), 404, "not_found");
  });
});

describe("org admin invites [FR-002, FR-003, FR-004, FR-008, FR-009, SC-002, SC-004; US2-AS1, AS2, AS6]", () => {
  it("[US2-AS1, SC-001] a co-admin invite: the invited address is an admin at once, nobody confirming", async () => {
    const org = await createOrg(w);
    const admin = await w.signIn(`ia-ad-${rand()}`);
    await setUpFirstAdmin(w, admin, org.orgId);
    const bea = await w.signIn(`ia-bea-${rand()}`);
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    expect((await bea.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(0);
    expect(await orgLookup(bea, inv.token)).toMatchObject({ state: "valid", orgName: org.orgName });
    expect(await acceptOrg(bea, inv.token)).toEqual({ state: "admin" });
    // an admin at once: the Admin tab counts the org; the data waits for the second step (FR-006 of 002)
    expect((await bea.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(1);
    expectError(await bea.get("/v1/admin/orgs"), 403, "mfa_required");
    // FR-009, SC-004: created, then confirmed by the accepter
    expect(await auditActions(inv.inviteId)).toEqual([
      "admin_invite.created",
      "admin_invite.confirmed",
    ]);
    const entry = await w.sql<{ actor: string; subject: string }>(
      "select actor_adult_id::text as actor, subject_adult_id::text as subject from audit.entry where invite_id = $1 and action = 'admin_invite.confirmed'",
      [inv.inviteId],
    );
    expect(entry).toEqual([{ actor: bea.userId, subject: bea.userId }]);
    // FR-008: the accepter and the org's other admin are told, and nobody is "waiting"
    expect(await acceptanceKinds(bea)).toEqual(["admin_acceptance_confirmed:subject"]);
    expect(await acceptanceKinds(admin)).toContain("admin_acceptance_confirmed:admin");
    for (const a of [admin, bea]) expect(await everyKind(a)).not.toContain("awaiting_confirmation");
  });

  it("[FR-003, FR-004, SC-002, US2-AS2] the wrong address, even an admin of another org, sees only the mask and nothing of the org; accept and decline are 403; the right address still works", async () => {
    const org = await createOrg(w);
    const other = await createOrg(w);
    const admin = await w.signIn(`ia-ae-${rand()}`);
    await setUpFirstAdmin(w, admin, org.orgId);
    const intruder = await w.signIn(`ia-int-${rand()}`);
    await setUpFirstAdmin(w, intruder, other.orgId);
    const bea = await w.signIn(`ia-beb-${rand()}`);
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    for (const who of [intruder]) {
      const res = await who.post("/v1/admin-invites/lookup", { token: inv.token });
      expect(res.body).toEqual({ state: "wrong_address", maskedEmail: mask(bea.email) });
      for (const hidden of [org.orgName, org.leagueName, admin.firstName, "Co Admin"])
        expect(JSON.stringify(res.body)).not.toContain(hidden);
      expectError(
        await who.post("/v1/admin-invites/accept", { token: inv.token }),
        403,
        "invite_wrong_address",
      );
      expectError(
        await who.post("/v1/admin-invites/decline", { token: inv.token }),
        403,
        "invite_wrong_address",
      );
    }
    expect(await auditActions(inv.inviteId)).toEqual(["admin_invite.created"]);
    expect(
      parsed(await intruder.get("/v1/admin/orgs"), 200, OrgsResponse).orgs.map((o) => o.id),
    ).toEqual([other.orgId]);
    expect(await acceptOrg(bea, inv.token)).toEqual({ state: "admin" });
  });

  it("[FR-006] a legacy phone invite: no_email, 410 invite_no_email on accept and decline, still pending", async () => {
    const org = await createOrg(w);
    const admin = await w.signIn(`ia-af-${rand()}`);
    await setUpFirstAdmin(w, admin, org.orgId);
    const bea = await w.signIn(`ia-bec-${rand()}`);
    const inv = await inviteCoAdmin(admin, org.orgId, bea);
    await makePhoneOnly("admin_invite_contact", inv.inviteId);
    expect(await orgLookup(bea, inv.token)).toEqual({ state: "no_email" });
    expectError(
      await bea.post("/v1/admin-invites/accept", { token: inv.token }),
      410,
      "invite_no_email",
    );
    expectError(
      await bea.post("/v1/admin-invites/decline", { token: inv.token }),
      410,
      "invite_no_email",
    );
    expect(await auditActions(inv.inviteId)).toEqual(["admin_invite.created"]);
  });

  it("[FR-005] an org invite for a phone number cannot be made (422)", async () => {
    const sw = await staffWorld(w, `ia-ph-${rand()}`);
    expectError(
      await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
        inviteeName: "Phone Pal",
        contact: { kind: "phone", value: "+14155550177" },
      }),
      422,
      "validation_failed",
    );
  });

  it("[US2-AS1, FR-002] an office role (registrar) is on staff at once, with no team", async () => {
    const sw = await staffWorld(w, `ia-of-${rand()}`);
    const reg = await w.signIn(`ia-reg-${rand()}`);
    const other = await w.signIn(`ia-regx-${rand()}`);
    const inv = await inviteOffice(sw.admin, sw.org.orgId, "registrar", reg);
    expect((await orgLookup(other, inv.token)).state).toBe("wrong_address");
    expectError(
      await other.post("/v1/admin-invites/accept", { token: inv.token }),
      403,
      "invite_wrong_address",
    );
    expect(await membershipCount(sw.org.orgId, reg.userId)).toBe(0);
    expect(await acceptOrg(reg, inv.token)).toEqual({
      state: "staff",
      teamId: null,
      position: null,
      positionLabel: null,
      headTaken: false,
      noTeam: false,
    });
    expect(await membershipCount(sw.org.orgId, reg.userId)).toBe(1);
    expectError(await reg.get("/v1/admin/orgs"), 403, "mfa_required"); // the registrar's role needs the second step
    expect(await auditActions(inv.inviteId)).toEqual([
      "admin_invite.created",
      "admin_invite.confirmed",
    ]);
    expect(await acceptanceKinds(reg)).toEqual(["staff_confirmed:subject"]);
    expect(await acceptanceKinds(sw.admin)).toContain("admin_acceptance_confirmed:admin");
    const mine = (await notices(reg)).find((n) => n.kind === "staff_confirmed");
    expect(mine?.params).toMatchObject({ scope: "org", roleLabel: "Registrar", needsMfa: true });
  });

  it("[US2-AS1, SC-001] a coach invite: the wrong address is refused; the right one joins the team at once and can open it", async () => {
    const sw = await staffWorld(w, `ia-st-${rand()}`);
    const team = Object.values(sw.team)[0] as string;
    const coach = await w.signIn(`ia-co-${rand()}`);
    const other = await w.signIn(`ia-co2-${rand()}`);
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, coach, { position: "assistant" });
    const seen = await other.post("/v1/admin-invites/lookup", { token: inv.token });
    expect(seen.body).toEqual({ state: "wrong_address", maskedEmail: mask(coach.email) });
    for (const hidden of [sw.org.orgName, sw.seasonName, "Navy", "Assistant"])
      expect(JSON.stringify(seen.body)).not.toContain(hidden);
    expectError(
      await other.post("/v1/admin-invites/accept", { token: inv.token }),
      403,
      "invite_wrong_address",
    );
    expectError(await coach.get(`/v1/teams/${team}`), 404, "not_found");
    expect(await acceptOrg(coach, inv.token)).toEqual({
      state: "staff",
      teamId: team,
      position: "assistant",
      positionLabel: "Assistant",
      headTaken: false,
      noTeam: false,
    });
    expect((await coach.get(`/v1/teams/${team}`)).status).toBe(200);
    expect(await auditActions(inv.inviteId)).toEqual([
      "admin_invite.created",
      "admin_invite.confirmed",
    ]);
    expect(await acceptanceKinds(coach)).toEqual(["staff_confirmed:subject"]);
    expect(await acceptanceKinds(sw.admin)).toContain("admin_acceptance_confirmed:admin");
    const admins = (await notices(sw.admin)).find((n) => n.kind === "admin_acceptance_confirmed");
    expect(admins?.params).toMatchObject({ teamName: Object.keys(sw.team)[0] });
  });

  it("[FR-010, US2-AS3] the head place was taken after the invite: the person joins as assistant, and they and the admins are told", async () => {
    const sw = await staffWorld(w, `ia-ht-${rand()}`);
    const team = Object.values(sw.team)[1] as string;
    const late = await w.signIn(`ia-late-${rand()}`);
    const first = await w.signIn(`ia-first-${rand()}`);
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, late, { position: "head" });
    // another coach joins as assistant and is moved into the head place behind the invite
    const firstInv = await inviteCoach(sw.admin, sw.org.orgId, team, first, {
      position: "assistant",
    });
    expect(await acceptAs(first, firstInv.token)).toBe("staff");
    const [assignment] = await w.sql<{ id: string }>(
      "select id from app.team_assignment where adult_id = $1 and team_id = $2 and status = 'active'",
      [first.userId, team],
    );
    await promoteToHead((assignment as { id: string }).id);

    expect(await acceptOrg(late, inv.token)).toEqual({
      state: "staff",
      teamId: team,
      position: "assistant",
      positionLabel: "Assistant",
      headTaken: true,
      noTeam: false,
    });
    const held = await w.sql<{ adult: string; position: string }>(
      "select adult_id::text as adult, position::text as position from app.team_assignment where team_id = $1 and status = 'active'",
      [team],
    );
    expect(held.filter((h) => h.position === "head").map((h) => h.adult)).toEqual([first.userId]);
    expect(held.find((h) => h.adult === late.userId)?.position).toBe("assistant");
    const mine = (await notices(late)).find((n) => n.kind === "staff_confirmed");
    expect(mine?.params).toMatchObject({ headTaken: true });
    const told = (await notices(sw.admin)).filter(
      (n) => n.kind === "admin_acceptance_confirmed" && n.params.headTaken === true,
    );
    expect(told).toHaveLength(1);
  });

  it("[FR-010, US2-AS4] the team was archived after the invite: the person joins the org with no team", async () => {
    const sw = await staffWorld(w, `ia-ar-${rand()}`);
    const team = Object.values(sw.team)[2] as string;
    const coach = await w.signIn(`ia-arc-${rand()}`);
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, coach, { position: "assistant" });
    const base = `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`;
    expect(
      (await sw.admin.post(`${base}/teams/${team}/archive`, { expectedVersion: 1 })).status,
    ).toBe(200);
    expect(await acceptOrg(coach, inv.token)).toEqual({
      state: "staff",
      teamId: null,
      position: null,
      positionLabel: null,
      headTaken: false,
      noTeam: true,
    });
    const [held] = await w.sql<{ memberships: string; assignments: string }>(
      `select (select count(*) from app.membership where adult_id = $1 and organization_id = $2 and role = 'coach' and status = 'active')::text as memberships,
              (select count(*) from app.team_assignment where adult_id = $1)::text as assignments`,
      [coach.userId, sw.org.orgId],
    );
    expect(held).toEqual({ memberships: "1", assignments: "0" });
    const mine = (await notices(coach)).find((n) => n.kind === "staff_confirmed");
    expect(mine?.params.teamName).toBeUndefined();
  });

  it("[contracts §1] already on the team: closed as today, the wrong address still learns nothing", async () => {
    const sw = await staffWorld(w, `ia-on-${rand()}`);
    const team = Object.values(sw.team)[3] as string;
    const coach = await w.signIn(`ia-onc-${rand()}`);
    const other = await w.signIn(`ia-ono-${rand()}`);
    const first = await inviteCoach(sw.admin, sw.org.orgId, team, coach, { position: "assistant" });
    await acceptAs(coach, first.token);
    const again = await inviteCoach(sw.admin, sw.org.orgId, team, coach, { position: "assistant" });
    expect((await orgLookup(other, again.token)).state).toBe("wrong_address");
    expect((await orgLookup(coach, again.token)).state).toBe("already_on_team");
    expect(await acceptOrg(coach, again.token)).toEqual({ state: "already_on_team" });
  });
});

describe("operator first-admin invites [US2-AS7, FR-003, FR-009]", () => {
  it("another address is refused; the invited address is an admin at once, with the one entry the operator path always wrote", async () => {
    const org = await createOrg(w);
    const first = await w.signIn(`ia-op-${rand()}`);
    const other = await w.signIn(`ia-opo-${rand()}`);
    const inv = await operatorInvite(w, org.orgId, { email: first.email });
    expect(await orgLookup(other, inv.token)).toEqual({
      state: "wrong_address",
      maskedEmail: mask(first.email),
    });
    expectError(
      await other.post("/v1/admin-invites/accept", { token: inv.token }),
      403,
      "invite_wrong_address",
    );
    expect(await acceptOrg(first, inv.token)).toEqual({ state: "admin" });
    expect(await auditActions(inv.inviteId)).toEqual([
      "admin_invite.created",
      "admin_invite.accepted_direct",
    ]);
    expect(await acceptanceKinds(first)).toEqual(["admin_joined:subject"]);
  });

  it("[FR-006] a legacy phone operator invite answers no_email", async () => {
    const org = await createOrg(w);
    const first = await w.signIn(`ia-opp-${rand()}`);
    const inv = await operatorInvite(w, org.orgId, { email: first.email });
    await makePhoneOnly("admin_invite_contact", inv.inviteId);
    expect(await orgLookup(first, inv.token)).toEqual({ state: "no_email" });
    expectError(
      await first.post("/v1/admin-invites/accept", { token: inv.token }),
      410,
      "invite_no_email",
    );
  });
});

describe("league admin invites [FR-003, FR-004, FR-006, FR-009]", () => {
  it("a different address sees the mask and is refused; the invited address becomes a league admin with one entry", async () => {
    const org = await createOrg(w);
    const carla = await w.signIn(`ia-lc-${rand()}`);
    const other = await w.signIn(`ia-lo-${rand()}`);
    const inv = await operatorLeagueInvite(w, org.leagueId, { email: carla.email });
    expect(await orgLookup(other, inv.token)).toEqual({
      state: "wrong_address",
      maskedEmail: mask(carla.email),
    });
    expectError(
      await other.post("/v1/admin-invites/accept", { token: inv.token }),
      403,
      "invite_wrong_address",
    );
    expectError(
      await other.post("/v1/admin-invites/decline", { token: inv.token }),
      403,
      "invite_wrong_address",
    );
    expect(
      (await carla.get<{ admin: { leagueCount: number } }>("/v1/me")).body.admin.leagueCount,
    ).toBe(0);
    expect(await acceptOrg(carla, inv.token)).toEqual({ state: "admin" });
    expect(
      (await carla.get<{ admin: { leagueCount: number } }>("/v1/me")).body.admin.leagueCount,
    ).toBe(1);
    expect(await auditActions(inv.inviteId)).toEqual([
      "league_invite.created",
      "league_invite.accepted",
    ]);
  });

  it("[FR-006] a legacy phone league invite answers no_email, and the creators refuse a phone", async () => {
    const org = await createOrg(w);
    const carla = await w.signIn(`ia-lp-${rand()}`);
    const inv = await operatorLeagueInvite(w, org.leagueId, { email: carla.email });
    await makePhoneOnly("league_invite_contact", inv.inviteId);
    expect(await orgLookup(carla, inv.token)).toEqual({ state: "no_email" });
    expectError(
      await carla.post("/v1/admin-invites/accept", { token: inv.token }),
      410,
      "invite_no_email",
    );
    expectError(
      await carla.post("/v1/admin-invites/decline", { token: inv.token }),
      410,
      "invite_no_email",
    );
  });
});

describe("removed routes [FR-007, contracts §3]", () => {
  it("the six acceptance, confirm and reject routes answer 404 not_found, for real invites", async () => {
    const sw = await staffWorld(w, `ia-rm-${rand()}`);
    const alice = await w.signIn(`ia-rma-${rand()}`);
    const gran = await w.signIn(`ia-rmg-${rand()}`);
    const child = await w.createChild(alice);
    const g = await guardianInvite(alice, child.id, gran.email);
    await gran.post("/v1/invites/accept", { token: g.token });
    for (const path of ["acceptance", "confirm", "reject"]) {
      const get = path === "acceptance";
      const call = (a: Actor, url: string) => (get ? a.get(url) : a.post(url, {}));
      expectError(await call(alice, `/v1/invites/${g.invite.inviteId}/${path}`), 404, "not_found");
      expectError(await call(gran, `/v1/invites/${g.invite.inviteId}/${path}`), 404, "not_found");
    }
    const coach = await w.signIn(`ia-rmc-${rand()}`);
    const team = Object.values(sw.team)[0] as string;
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, coach, { position: "assistant" });
    for (const path of ["acceptance", "confirm", "reject"]) {
      const get = path === "acceptance";
      const url = `/v1/admin/invites/${inv.inviteId}/${path}`;
      expectError(await (get ? sw.admin.get(url) : sw.admin.post(url, {})), 404, "not_found");
    }
  });
});

describe("decline by the wrong address [FR-004, SC-002]", () => {
  const statusOf = async (inviteId: string) =>
    (
      await w.sql<{ status: string }>("select status from app.admin_invite where id = $1", [
        inviteId,
      ])
    )[0]?.status;

  it("a coach invite, an office-role invite and an operator first-admin invite: decline by another address is 403 and the invite stays pending", async () => {
    const sw = await staffWorld(w, `ia-dc-${rand()}`);
    const team = Object.values(sw.team)[0] as string;
    const coach = await w.signIn(`ia-dco-${rand()}`);
    const reg = await w.signIn(`ia-dre-${rand()}`);
    const first = await w.signIn(`ia-dfi-${rand()}`);
    const other = await w.signIn(`ia-dot-${rand()}`);
    const org2 = await createOrg(w);
    const invites = [
      { inv: await inviteCoach(sw.admin, sw.org.orgId, team, coach, { position: "assistant" }) },
      { inv: await inviteOffice(sw.admin, sw.org.orgId, "registrar", reg) },
      { inv: await operatorInvite(w, org2.orgId, { email: first.email }) },
    ];
    for (const { inv } of invites) {
      expectError(
        await other.post("/v1/admin-invites/decline", { token: inv.token }),
        403,
        "invite_wrong_address",
      );
      expect(await statusOf(inv.inviteId)).toBe("pending");
    }
    // the invited addresses can still accept
    expect((await acceptOrg(coach, invites[0]?.inv.token as string)).state).toBe("staff");
    expect((await acceptOrg(reg, invites[1]?.inv.token as string)).state).toBe("staff");
    expect(await acceptOrg(first, invites[2]?.inv.token as string)).toEqual({ state: "admin" });
  });
});

describe("staff removal after a direct accept [FR-012]", () => {
  it("an admin removes a coach who joined by accepting: 204, and the team is closed to them", async () => {
    const sw = await staffWorld(w, `ia-rm-${rand()}`);
    const team = Object.values(sw.team)[0] as string;
    const coach = await w.signIn(`ia-rmc-${rand()}`);
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, coach, { position: "assistant" });
    expect((await acceptOrg(coach, inv.token)).state).toBe("staff");
    expect((await coach.get(`/v1/teams/${team}`)).status).toBe(200);
    const m = await memberOf(sw.admin, sw.org.orgId, coach.userId);
    const res = await sw.admin.post(
      `/v1/admin/orgs/${sw.org.orgId}/people/${coach.userId}/remove-from-staff`,
      {
        expectedMembershipIds: m.memberships.map((x) => x.membershipId),
        expectedAssignmentIds: m.seasons.flatMap((x) => x.assignments.map((a) => a.assignmentId)),
      },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expectError(await coach.get(`/v1/teams/${team}`), 404, "not_found");
  });
});

describe("share messages [FR-013, contracts §9.6]", () => {
  it("the guardian and the org invite messages say to sign in with the address the invite is for, and never mention a confirmation", async () => {
    const alice = await w.signIn(`ia-sm-${rand()}`);
    const child = await w.createChild(alice);
    const g = await guardianInvite(alice, child.id, `sm-${rand()}@example.test`);
    expect(g.shareMessage).toContain(
      "Open this link on your phone and sign in with the email address the invite is for: ",
    );
    expect(g.shareMessage).toContain(g.inviteUrl);
    expect(g.shareMessage).toContain(`${alice.firstName} invited you to be a guardian on `);
    const org = await createOrg(w);
    const admin = await w.signIn(`ia-sma-${rand()}`);
    await setUpFirstAdmin(w, admin, org.orgId);
    const o = await inviteCoAdmin(admin, org.orgId, { email: `sm-${rand()}@example.test` });
    expect(o.message).toContain(
      "Open this link on your phone and sign in with the email address the invite is for: ",
    );
    expect(o.message).toContain(o.url);
    for (const message of [g.shareMessage, o.message])
      expect(message).not.toMatch(/confirm|waiting|approv/i);
  });

  it("the office-role and coach invite messages say the same, and never mention a confirmation", async () => {
    const sw = await staffWorld(w, `ia-sw-${rand()}`);
    const team = Object.values(sw.team)[0] as string;
    const office = await inviteOffice(sw.admin, sw.org.orgId, "registrar", {
      email: `sm-${rand()}@example.test`,
    });
    const coach = await inviteCoach(sw.admin, sw.org.orgId, team, {
      email: `sm-${rand()}@example.test`,
    });
    for (const m of [office, coach]) {
      expect(m.message).toContain(
        "Open this link on your phone and sign in with the email address the invite is for: ",
      );
      expect(m.message).toContain(m.url);
      expect(m.message).not.toMatch(/confirm|waiting|approv/i);
    }
  });
});

describe("[spike S1, research R2] the address check is only as strong as the proof of the address", () => {
  const stack = readStackEnv();
  const authFetch = (path: string, body: unknown) =>
    fetch(`${stack.apiUrl}${path}`, {
      method: "POST",
      headers: { apikey: stack.publishableKey, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("a password sign-up for an invited address with no account yet gets no session, and the address stays unconfirmed", async () => {
    const org = await createOrg(w);
    const admin = await w.signIn(`ia-s1-${rand()}`);
    await setUpFirstAdmin(w, admin, org.orgId);
    const email = `ia-pw-${rand()}@example.test`;
    await inviteCoAdmin(admin, org.orgId, { email });
    const password = `Pw-${rand()}-${rand()}-xyz`;
    const res = await authFetch("/auth/v1/signup", { email, password });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.access_token, "no session from a password sign-up").toBeUndefined();
    const rows = await w.sql<{ confirmed: boolean }>(
      "select email_confirmed_at is not null as confirmed from auth.users where lower(email) = $1",
      [email],
    );
    expect(rows.every((r) => !r.confirmed)).toBe(true);
    // and the password does not open a session later either: the address was never proven
    const login = await authFetch("/auth/v1/token?grant_type=password", { email, password });
    const loginBody = (await login.json()) as Record<string, unknown>;
    expect(login.status).toBeGreaterThanOrEqual(400);
    expect(loginBody.access_token).toBeUndefined();
  });

  it("asking for a sign-in code for an invited address gives no session until the code from that mailbox is entered", async () => {
    const email = `ia-otp-${rand()}@example.test`;
    const anon = createClient(stack.apiUrl, stack.publishableKey, authOptions);
    const res = await anon.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    expect(res.error).toBeNull();
    expect(res.data.session).toBeNull();
    const rows = await w.sql<{ confirmed: boolean }>(
      "select email_confirmed_at is not null as confirmed from auth.users where lower(email) = $1",
      [email],
    );
    expect(rows.every((r) => !r.confirmed)).toBe(true);
  });

  /** The stranger signs up with a password; the owner gets the unrequested sign-in email. */
  async function strangerSignsUp() {
    const email = `ia-own-${rand()}@example.test`;
    const password = `Pw-${rand()}-${rand()}-xyz`;
    const signup = await authFetch("/auth/v1/signup", { email, password });
    const signupBody = (await signup.json()) as Record<string, unknown>;
    expect(signupBody.access_token, "no session from the stranger's sign-up").toBeUndefined();
    const mail = (await emailsTo(email)).find((m) => m.subject === "Your sign-in code");
    expect(mail, "the sign-up sends the sign-in code email").toBeDefined();
    const shape = readEmail(mail?.html ?? "");
    return {
      email,
      password,
      code: shape.codes[0] as string,
      tokenHash: (shape.hrefs[0] as string).split("#th=")[1] as string,
    };
  }
  const passwordLogin = async (email: string, password: string) => {
    const res = await authFetch("/auth/v1/token?grant_type=password", { email, password });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  /** Mail is limited to one a minute per address, so the last send times move back instead of waiting. */
  const allowAnotherEmail = (email: string) =>
    w.sql(
      `update auth.users set confirmation_sent_at = confirmation_sent_at - interval '5 minutes',
              recovery_sent_at = recovery_sent_at - interval '5 minutes' where lower(email) = $1`,
      [email],
    );
  /** The owner asks for a code the way the app does and returns the newest one (not `not`). */
  async function ownerAsksForCode(email: string, not: string) {
    await allowAnotherEmail(email);
    const owner = createClient(stack.apiUrl, stack.publishableKey, authOptions);
    const asked = await owner.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    expect(asked.error).toBeNull();
    const codes = (await emailsTo(email, 2))
      .filter((m) => m.subject === "Your sign-in code")
      .map((m) => readEmail(m.html).codes[0])
      .filter((c) => c !== not);
    expect(codes, "a second, different code").toHaveLength(1);
    return { owner, code: codes[0] as string };
  }

  it("the owner asks for a code and signs in with it: the stranger's password is refused afterwards", async () => {
    const t = await strangerSignsUp();
    const { owner, code } = await ownerAsksForCode(t.email, t.code);
    const verified = await owner.auth.verifyOtp({ email: t.email, token: code, type: "email" });
    expect(verified.error).toBeNull();
    expect(verified.data.session).not.toBeNull();
    const login = await passwordLogin(t.email, t.password);
    expect(login.status).toBeGreaterThanOrEqual(400);
    expect(login.body.access_token).toBeUndefined();
  });

  it("the owner uses the unrequested code from the stranger's sign-up: signed in, the stranger's password is refused, and the owner can sign in by code again", async () => {
    const t = await strangerSignsUp();
    const owner = createClient(stack.apiUrl, stack.publishableKey, authOptions);
    const verified = await owner.auth.verifyOtp({ email: t.email, token: t.code, type: "email" });
    expect(verified.error).toBeNull();
    expect(verified.data.session).not.toBeNull();
    const login = await passwordLogin(t.email, t.password);
    expect(login.status).toBeGreaterThanOrEqual(400);
    expect(login.body.access_token).toBeUndefined();
    const again = await ownerAsksForCode(t.email, t.code);
    const second = await again.owner.auth.verifyOtp({
      email: t.email,
      token: again.code,
      type: "email",
    });
    expect(second.error).toBeNull();
    expect(second.data.session).not.toBeNull();
  });

  it("the owner taps the app link of the unrequested email (token_hash, as the app does): signed in, the stranger's password is refused", async () => {
    const t = await strangerSignsUp();
    const owner = createClient(stack.apiUrl, stack.publishableKey, authOptions);
    const verified = await owner.auth.verifyOtp({ token_hash: t.tokenHash, type: "email" });
    expect(verified.error).toBeNull();
    expect(verified.data.session).not.toBeNull();
    const login = await passwordLogin(t.email, t.password);
    expect(login.status).toBeGreaterThanOrEqual(400);
    expect(login.body.access_token).toBeUndefined();
  });

  it("a password set by an admin after the address is confirmed keeps working (the e2e harness way), also after an email change", async () => {
    const me = await w.signIn(`ia-adm-${rand()}`);
    const admin = createClient(stack.apiUrl, stack.secretKey, authOptions);
    const password = `Pw-${rand()}-${rand()}-xyz`;
    const set = await admin.auth.admin.updateUserById(me.userId, { password });
    expect(set.error).toBeNull();
    expect((await passwordLogin(me.email, password)).status).toBe(200);
    const changed = `ia-chg-${rand()}@example.test`;
    const moved = await admin.auth.admin.updateUserById(me.userId, {
      email: changed,
      email_confirm: true,
    });
    expect(moved.error).toBeNull();
    expect((await passwordLogin(changed, password)).status).toBe(200);
  });
});
