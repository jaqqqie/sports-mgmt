import type { Approval, StaffInviteRow } from "@sm/contracts";
import type { Tx } from "../pool.js";

/** 051: the commands and reads for starting a league or club (supabase migration 100). Each rule is the database's. */

export type Kind = "league" | "org";

/** True on a replay: nothing was written. */
export async function startLeague(tx: Tx, id: string, name: string): Promise<boolean> {
  const rows = await tx<{ replayed: boolean }[]>`
    select app.start_league(${id}::uuid, ${name}::text) as replayed`;
  return rows[0]?.replayed === true;
}

export async function startClub(tx: Tx, id: string, name: string): Promise<boolean> {
  const rows = await tx<{ replayed: boolean }[]>`
    select app.start_club(${id}::uuid, ${name}::text) as replayed`;
  return rows[0]?.replayed === true;
}

export async function addLeagueClub(
  tx: Tx,
  leagueId: string,
  club: { id: string; name: string; iRunIt: boolean },
): Promise<boolean> {
  const rows = await tx<{ replayed: boolean }[]>`
    select app.add_league_club(${leagueId}::uuid, ${club.id}::uuid, ${club.name}::text,
                               ${club.iRunIt}::boolean) as replayed`;
  return rows[0]?.replayed === true;
}

export async function inviteClubAdmin(
  tx: Tx,
  input: {
    leagueId: string;
    orgId: string;
    id: string;
    name: string;
    email: string;
    tokenHash: Buffer;
  },
): Promise<{ invite: StaffInviteRow; roleLabel: string; replayed: boolean }> {
  const made = await tx<{ replayed: boolean }[]>`
    select app.invite_club_admin(${input.leagueId}::uuid, ${input.orgId}::uuid, ${input.id}::uuid,
                                 ${input.name}::text, ${input.email}::text,
                                 ${input.tokenHash}::bytea) as replayed`;
  const rows = await tx<
    {
      invite_id: string;
      invitee_name: string;
      expires_at: Date;
      inviter_name: string;
      role_key: string;
      role_label: string;
    }[]
  >`select * from app.league_club_invite(${input.leagueId}::uuid, ${input.id}::uuid)`;
  const r = rows[0] as (typeof rows)[number];
  return {
    invite: {
      inviteId: r.invite_id,
      inviteeName: r.invitee_name,
      status: "pending",
      expiresAt: r.expires_at.toISOString(),
      inviterName: r.inviter_name,
      roleKey: r.role_key,
      team: null,
      position: null,
    },
    roleLabel: r.role_label,
    replayed: made[0]?.replayed === true,
  };
}

export async function renameWaiting(tx: Tx, kind: Kind, id: string, name: string): Promise<void> {
  await tx`select app.rename_waiting(${kind}::text, ${id}::uuid, ${name}::text)`;
}

export async function sendAgain(tx: Tx, kind: Kind, id: string, name: string): Promise<void> {
  await tx`select app.send_again(${kind}::text, ${id}::uuid, ${name}::text)`;
}

/** Undefined when the caller can't read the league or club page. */
export async function approvalOf(tx: Tx, kind: Kind, id: string): Promise<Approval | undefined> {
  const rows = await tx<Approval[]>`
    select state, reason from app.approval_of(${kind}::text, ${id}::uuid)`;
  return rows[0];
}
