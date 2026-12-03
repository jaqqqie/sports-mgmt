import type { AdminInviteRow, StaffInviteRow } from "@sm/contracts";
import type { Tx } from "../pool.js";

const OPERATOR_NAME = "Sports app team";

interface InviteRowDb {
  id: string;
  invitee_name: string;
  status: "pending" | "awaiting_confirmation";
  expires_at: Date;
  inviter_name: string | null;
  inviter_kind: "adult" | "operator";
  role_key: string;
  role_label: string;
  role_is_admin: boolean;
  team_id: string | null;
  team_name: string | null;
  team_season_id: string | null;
  position: "head" | "assistant" | null;
}

function toInviteRow(r: InviteRowDb): StaffInviteRow {
  return {
    inviteId: r.id,
    inviteeName: r.invitee_name,
    status: r.status,
    expiresAt: r.expires_at.toISOString(),
    inviterName: r.inviter_kind === "operator" ? OPERATOR_NAME : (r.inviter_name ?? "An admin"),
    roleKey: r.role_key,
    team:
      r.team_id && r.team_name !== null && r.team_season_id
        ? { id: r.team_id, name: r.team_name, seasonId: r.team_season_id }
        : null,
    position: r.position,
  };
}

/** 002's row shape: what `OrgDetail.openInvites` carries (admin roles only). */
export function toAdminInviteRow(r: StaffInviteRow): AdminInviteRow {
  return {
    inviteId: r.inviteId,
    inviteeName: r.inviteeName,
    status: r.status,
    expiresAt: r.expiresAt,
    inviterName: r.inviterName,
  };
}

/**
 * Open invites of the org (pending or awaiting confirmation, by effective status). `admin` picks the invites of
 * admin roles (the Admins card, fact F4), `staff` the other roles (the Staff page). Created order.
 */
export async function openInviteRows(
  tx: Tx,
  orgId: string,
  pool: "admin" | "staff",
): Promise<StaffInviteRow[]> {
  const wantAdmin = pool === "admin";
  const rows = await tx<InviteRowDb[]>`
    select i.id, i.invitee_name, i.effective_status as status, i.inviter_kind,
           case when i.effective_status = 'awaiting_confirmation' then i.acceptance_expires_at else i.expires_at end as expires_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = i.invited_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.invite_id = i.id and e.action = 'admin_invite.created' limit 1)) as inviter_name,
           i.role as role_key, r.label as role_label, app.role_is_admin(i.role) as role_is_admin,
           t.id as team_id, t.name as team_name, t.season_id as team_season_id, i.position::text as position
      from app.admin_invite_v i
      join app.role r on r.key = i.role
      left join app.team t on t.id = i.team_id
     where i.organization_id = ${orgId}::uuid
       and i.effective_status in ('pending', 'awaiting_confirmation')
       and app.role_is_admin(i.role) = ${wantAdmin}::boolean
     order by i.created_at, i.id`;
  return rows.map(toInviteRow);
}

/** One invite as the pending row the app shows after creating it, with its role's words for the share message. */
export async function readInvite(
  tx: Tx,
  inviteId: string,
): Promise<{ invite: StaffInviteRow; role: { label: string; isAdmin: boolean } }> {
  const rows = await tx<InviteRowDb[]>`
    select i.id, i.invitee_name, i.effective_status as status, i.inviter_kind, i.expires_at,
           (select a.first_name || ' ' || a.last_name from app.adult a where a.id = i.invited_by_adult_id) as inviter_name,
           i.role as role_key, r.label as role_label, app.role_is_admin(i.role) as role_is_admin,
           t.id as team_id, t.name as team_name, t.season_id as team_season_id, i.position::text as position
      from app.admin_invite_v i
      join app.role r on r.key = i.role
      left join app.team t on t.id = i.team_id
     where i.id = ${inviteId}::uuid`;
  const r = rows[0] as InviteRowDb;
  return { invite: toInviteRow(r), role: { label: r.role_label, isAdmin: r.role_is_admin } };
}
