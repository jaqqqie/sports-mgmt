/**
 * 007 (specs/007-office-staff) support for the office-staff integration tests: invite, accept and confirm a registrar or
 * treasurer over HTTP, and a world with Priya (registrar and assistant on K–2nd Navy), Tom (treasurer) and Jordan's pending
 * registrar invite. Raw JSON shapes on purpose: these tests must compile before packages/contracts learns the 007 fields
 * (contracts/api.md §1), so new fields are read from the response body, never through a schema that would strip them.
 * Additive: nothing in _util.ts changed.
 */
import { randomUUID } from "node:crypto";
import { AdminInviteCreateResponse, StaffMember } from "@sm/contracts";
import { expect } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  acceptAs,
  enrollMfa,
  inviteCoach,
  type MfaSetup,
  type OrgRef,
  parsed,
  type StaffWorld,
  staffPageOf,
  staffWorld,
  tokenFromAdminInviteUrl,
} from "./_util.js";

/** data-model §2, verbatim. */
export const REGISTRAR_DESCRIPTION =
  "Sees seasons, divisions and teams. Registrations and eligibility documents come later. Needs the Face ID step.";
export const TREASURER_DESCRIPTION =
  "Sees seasons, divisions and teams. Payments and reports come later. Needs the Face ID step.";

/** The 007 fields of a staff member page (contracts/api.md §1). */
export interface OfficeMember {
  adultId: string;
  firstName: string;
  lastName: string;
  isMe: boolean;
  memberships: {
    membershipId: string;
    roleKey: string;
    since: string;
    secondStep: "set_up" | "not_set_up" | null;
  }[];
  seasons: { season: { id: string }; assignments: { assignmentId: string; teamName: string }[] }[];
  can: { removeFromStaff: boolean; removeRole: boolean; resetSecondStep: boolean };
}

/** GET …/people/:adultId as `reader`, raw (asserts 200). The ordinary schema check still has to pass. */
export async function memberOf(
  reader: Actor,
  orgId: string,
  adultId: string,
): Promise<OfficeMember> {
  const res = await reader.get(`/v1/admin/orgs/${orgId}/people/${adultId}`);
  parsed(res, 200, StaffMember);
  return res.body as OfficeMember;
}

/** POST …/invites for an org-wide role (no team, no position); asserts 201. The id is client-chosen. */
export async function inviteOffice(
  inviter: Actor,
  orgId: string,
  roleKey: string,
  invitee: { email: string },
  name = "Jordan Ellis",
): Promise<{ inviteId: string; token: string; url: string; message: string }> {
  const out = parsed(
    await inviter.post(`/v1/admin/orgs/${orgId}/invites`, {
      id: randomUUID(),
      inviteeName: name,
      contact: { kind: "email", value: invitee.email },
      roleKey,
    }),
    201,
    AdminInviteCreateResponse,
  );
  const { inviteUrl, shareMessage } = out;
  if (inviteUrl === null || shareMessage === null) throw new Error("expected a new invite link");
  return {
    inviteId: out.invite.inviteId,
    token: tokenFromAdminInviteUrl(inviteUrl),
    url: inviteUrl,
    message: shareMessage,
  };
}

/** Invite, accept (as `actor`), confirm (as the world's admin) an org-wide role. Returns the invite and the new membership id. */
export async function addOfficeRole(
  sw: { org: OrgRef; admin: Actor },
  actor: Actor,
  roleKey: string,
): Promise<{ inviteId: string; membershipId: string }> {
  const inv = await inviteOffice(sw.admin, sw.org.orgId, roleKey, actor, actor.firstName);
  expect(await acceptAs(actor, inv.token)).toBe("awaiting_confirmation");
  const conf = await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`);
  expect(conf.status, JSON.stringify(conf.body)).toBe(200);
  const person = (await staffPageOf(sw.admin, sw.org.orgId)).people.find(
    (p) => p.adultId === actor.userId,
  );
  const membership = person?.memberships.find((m) => m.roleKey === roleKey);
  expect(membership, `the ${roleKey} membership is on the Staff page`).toBeDefined();
  return {
    inviteId: inv.inviteId,
    membershipId: (membership as { membershipId: string }).membershipId,
  };
}

/** An existing signed-in adult becomes a coach of `teamId` through invite, accept, confirm. */
export async function addCoachRole(
  sw: { org: OrgRef; admin: Actor },
  actor: Actor,
  teamId: string,
  position: "head" | "assistant",
): Promise<{ inviteId: string }> {
  const inv = await inviteCoach(sw.admin, sw.org.orgId, teamId, actor, { position });
  expect(await acceptAs(actor, inv.token)).toBe("awaiting_confirmation");
  const conf = await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`);
  expect(conf.status, JSON.stringify(conf.body)).toBe(200);
  return { inviteId: inv.inviteId };
}

/** A new signed-in adult with a named profile and an org-wide role. */
export async function officeUser(
  w: World,
  sw: { org: OrgRef; admin: Actor },
  roleKey: string,
  tag: string,
  name: { firstName: string; lastName: string },
): Promise<{ actor: Actor; inviteId: string; membershipId: string }> {
  const actor = await w.signIn(`${tag}-${Math.random().toString(36).slice(2, 6)}`, {
    profile: {
      firstName: name.firstName,
      lastName: name.lastName,
      phone: `+1512555${String(Math.floor(1000 + Math.random() * 9000))}`,
    },
  });
  return { actor, ...(await addOfficeRole(sw, actor, roleKey)) };
}

export interface OfficeWorld extends StaffWorld {
  /** Priya Natarajan: registrar, and assistant on K–2nd Navy. No second step set up. */
  priya: {
    actor: Actor;
    registrarMembershipId: string;
    coachMembershipId: string;
    assignmentId: string;
  };
  /** Tom Becker: treasurer. Second step set up (a passkey, check passed). */
  tom: { actor: Actor; membershipId: string; mfa: MfaSetup };
  /** Jordan Ellis: a pending registrar invite (no account). */
  jordan: { inviteId: string; actor: Actor };
}

export const K2N = "K–2nd Navy";

/** The spec's example staff on the Fall 2027 world: Priya, Tom and Jordan's pending registrar invite. */
export async function officeWorld(w: World, tag: string): Promise<OfficeWorld> {
  const sw = await staffWorld(w, tag);
  const priya = await w.signIn(`${tag}-priya`, {
    profile: { firstName: "Priya", lastName: "Natarajan", phone: "+15125550231" },
  });
  const reg = await addOfficeRole(sw, priya, "registrar");
  await addCoachRole(sw, priya, sw.team[K2N] as string, "assistant");
  const person = (await staffPageOf(sw.admin, sw.org.orgId)).people.find(
    (p) => p.adultId === priya.userId,
  );
  const coachM = person?.memberships.find((m) => m.roleKey === "coach");
  const assignment = person?.assignments.find((a) => a.teamName === K2N);
  expect(coachM && assignment, "priya coaches K–2nd Navy").toBeTruthy();
  const tomActor = await w.signIn(`${tag}-tom`, {
    profile: { firstName: "Tom", lastName: "Becker", phone: "+15125550232" },
  });
  const treasurer = await addOfficeRole(sw, tomActor, "treasurer");
  const tomMfa = await enrollMfa(tomActor);
  const jordanActor = await w.signIn(`${tag}-jordan`, {
    profile: { firstName: "Jordan", lastName: "Ellis", phone: "+15125550233" },
  });
  const jordanInvite = await inviteOffice(sw.admin, sw.org.orgId, "registrar", jordanActor);
  return {
    ...sw,
    priya: {
      actor: priya,
      registrarMembershipId: reg.membershipId,
      coachMembershipId: (coachM as { membershipId: string }).membershipId,
      assignmentId: (assignment as { assignmentId: string }).assignmentId,
    },
    tom: { actor: tomActor, membershipId: treasurer.membershipId, mfa: tomMfa },
    jordan: { inviteId: jordanInvite.inviteId, actor: jordanActor },
  };
}
