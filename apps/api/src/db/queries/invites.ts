import { createHash, randomBytes } from "node:crypto";
import type { AcceptResponse, LookupResponse, Relationship } from "@sm/contracts";
import type { Tx } from "../pool.js";

/** 32 random bytes, base64url (43 characters, 256 bits). The raw token is returned once and never stored or logged. */
export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Only this hash is stored (plan "Invites"): the lookup hashes the presented token the same way. */
export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export interface CreatedInvite {
  inviteId: string;
  inviteeName: string;
  relationship: Relationship;
  expiresAt: string;
}

interface InviteRow {
  id: string;
  invitee_name: string;
  relationship: Relationship;
  expires_at: Date;
}

async function readInvite(tx: Tx, inviteId: string): Promise<CreatedInvite> {
  const rows = await tx<InviteRow[]>`
    select id, invitee_name, relationship, expires_at from app.guardian_invite_v where id = ${inviteId}::uuid`;
  const r = rows[0] as InviteRow;
  return {
    inviteId: r.id,
    inviteeName: r.invitee_name,
    relationship: r.relationship,
    expiresAt: r.expires_at.toISOString(),
  };
}

/** My own first name, for the share message (`app.adult` shows me my own row). */
export async function myFirstName(tx: Tx): Promise<string> {
  const rows = await tx<{ first_name: string }[]>`
    select first_name from app.adult where id = authz.current_adult_id()`;
  return rows[0]?.first_name ?? "";
}

export async function createInvite(
  tx: Tx,
  input: {
    childId: string;
    inviteeName: string;
    relationship: Relationship;
    contactKind: "email";
    contactValue: string;
    tokenHash: Buffer;
  },
): Promise<CreatedInvite & { inviterFirstName: string }> {
  const rows = await tx<{ id: string }[]>`
    select app.create_invite(${input.childId}::uuid, ${input.inviteeName}::text,
                             ${input.relationship}::app.relationship, ${input.contactKind}::app.contact_kind,
                             ${input.contactValue}::text, ${input.tokenHash}::bytea) as id`;
  const invite = await readInvite(tx, (rows[0] as { id: string }).id);
  return { ...invite, inviterFirstName: await myFirstName(tx) };
}

export async function reshareInvite(
  tx: Tx,
  inviteId: string,
  tokenHash: Buffer,
): Promise<{ expiresAt: string; inviterFirstName: string }> {
  await tx`select app.reshare_invite(${inviteId}::uuid, ${tokenHash}::bytea)`;
  const invite = await readInvite(tx, inviteId);
  return { expiresAt: invite.expiresAt, inviterFirstName: await myFirstName(tx) };
}

export async function revokeInvite(tx: Tx, inviteId: string): Promise<void> {
  await tx`select app.revoke_invite(${inviteId}::uuid)`;
}

interface LookupRow {
  state: LookupResponse["state"];
  invite_id: string | null;
  inviter_first_name: string | null;
  child_first_name: string | null;
  relationship: Relationship | null;
  masked_email: string | null;
}

/** FR-016/FR-017: only a valid invite reveals anything, and then only three values. */
export async function lookupInvite(tx: Tx, tokenHash: Buffer): Promise<LookupResponse> {
  const rows = await tx<LookupRow[]>`select * from app.lookup_invite(${tokenHash}::bytea)`;
  const r = rows[0];
  if (
    r?.state === "valid" &&
    r.invite_id &&
    r.inviter_first_name !== null &&
    r.child_first_name !== null &&
    r.relationship
  ) {
    return {
      state: "valid",
      inviteId: r.invite_id,
      inviterFirstName: r.inviter_first_name,
      childFirstName: r.child_first_name,
      relationship: r.relationship,
    };
  }
  if (r?.state === "already_guardian") return { state: "already_guardian" };
  if (r?.state === "own_invite") return { state: "own_invite" };
  if (r?.state === "no_email") return { state: "no_email" };
  if (r?.state === "wrong_address" && r.masked_email) {
    return { state: "wrong_address", maskedEmail: r.masked_email };
  }
  return { state: "invalid" };
}

export async function acceptInvite(tx: Tx, tokenHash: Buffer): Promise<AcceptResponse> {
  const rows = await tx<
    { state: string; child_id: string | null }[]
  >`select * from app.accept_invite(${tokenHash}::bytea)`;
  const r = rows[0];
  if (r?.state === "guardian" && r.child_id) return { state: "guardian", childId: r.child_id };
  return { state: "already_guardian" };
}

export async function declineInvite(tx: Tx, tokenHash: Buffer): Promise<void> {
  await tx`select app.decline_invite(${tokenHash}::bytea)`;
}
