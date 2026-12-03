import type { NoticeItem, NoticesResponse } from "@sm/contracts";
import type { Tx } from "../pool.js";
import { type Cursor, encodeCursor, MICROS_FORMAT } from "./cursor.js";

interface Row {
  id: string;
  kind: NoticeItem["kind"];
  audience: NoticeItem["audience"];
  created_at: Date;
  created_micros: string;
  read_at: Date | null;
  child_id: string | null;
  invite_id: string | null;
  organization_id: string | null;
  admin_invite_id: string | null;
  params: NoticeItem["params"];
  has_child_access: boolean;
  confirmable: boolean;
  is_org_admin: boolean;
  admin_confirmable: boolean;
  team_id: string | null;
  in_my_team: boolean;
  my_teams_count: number;
}

/** 006 staff kinds: their target is a team of mine or the Teams tab, computed now (contracts/api.md "Notices"). */
const MY_TEAM_KINDS: ReadonlySet<string> = new Set([
  "staff_confirmed",
  "staff_assigned",
  "staff_position_changed",
]);
const STAFF_KINDS: ReadonlySet<string> = new Set([
  ...MY_TEAM_KINDS,
  "staff_unassigned",
  "staff_removed",
  "staff_role_removed",
  "staff_invite_rejected",
]);

function staffTarget(r: Row): NoticeItem["target"] {
  if (MY_TEAM_KINDS.has(r.kind) && r.team_id && r.in_my_team)
    return { type: "my_team", teamId: r.team_id };
  if ((MY_TEAM_KINDS.has(r.kind) || r.kind === "staff_unassigned") && r.my_teams_count > 0)
    return { type: "my_teams" };
  return { type: "none" };
}

function toItem(r: Row): NoticeItem {
  // The target is computed now, so a notice about a child I lost opens nothing (spec: navigation, last bullet).
  let target: NoticeItem["target"] = { type: "none" };
  if (STAFF_KINDS.has(r.kind)) target = staffTarget(r);
  else if (r.confirmable && r.invite_id)
    target = { type: "confirm_acceptance", inviteId: r.invite_id };
  else if (r.admin_confirmable && r.organization_id && r.admin_invite_id)
    target = {
      type: "confirm_admin_acceptance",
      organizationId: r.organization_id,
      inviteId: r.admin_invite_id,
    };
  else if (r.is_org_admin && r.organization_id)
    target = { type: "admin_org", organizationId: r.organization_id };
  else if (r.has_child_access && r.child_id) target = { type: "child", childId: r.child_id };
  return {
    id: r.id,
    kind: r.kind,
    audience: r.audience,
    createdAt: r.created_at.toISOString(),
    readAt: r.read_at ? r.read_at.toISOString() : null,
    childId: r.child_id,
    inviteId: r.invite_id,
    organizationId: r.organization_id,
    adminInviteId: r.admin_invite_id,
    params: r.params,
    target,
  };
}

/** Selected columns shared by the list and the single read. RLS limits `app.notice` to my own rows. */
const columns = (tx: Tx) => tx`
  n.id, n.kind, n.audience, n.created_at,
  to_char(n.created_at at time zone 'utc', ${MICROS_FORMAT}::text) as created_micros,
  n.read_at, n.child_id, n.invite_id, n.organization_id, n.admin_invite_id, n.params,
  (n.child_id is not null and n.child_id in (select authz.my_active_child_ids())) as has_child_access,
  coalesce(n.kind = 'acceptance_awaiting_confirmation' and n.invite_id is not null
     and n.child_id in (select authz.my_managed_child_ids())
     and exists (select 1 from app.guardian_invite_v i
                  where i.id = n.invite_id and i.effective_status = 'awaiting_confirmation'), false) as confirmable,
  -- Admin targets (contracts/api.md Notices): still an active admin, no MFA needed to compute it.
  coalesce(n.organization_id in (select authz.my_admin_area_org_ids()), false) as is_org_admin,
  -- app.admin_invite_awaiting_for_me needs no MFA: true only for an active admin of the invite's org while it awaits.
  coalesce(n.kind = 'admin_acceptance_awaiting_confirmation' and n.audience = 'admin'
     and n.admin_invite_id is not null
     and n.organization_id in (select authz.my_org_ids_holding('staff.manage'::app.permission_key))
     and app.admin_invite_awaiting_for_me(n.admin_invite_id),
     false) as admin_confirmable,
  -- 006: the staff notice's team, and whether I may still open it (a team of mine now, ended or archived: no).
  n.team_id,
  coalesce(n.team_id in (select authz.my_team_ids_with('own_teams.read'::app.permission_key)), false) as in_my_team,
  (select count(*)::int from authz.my_team_ids_with('own_teams.read'::app.permission_key)) as my_teams_count`;

export async function listNotices(
  tx: Tx,
  limit: number,
  cursor: Cursor | null,
): Promise<NoticesResponse> {
  const after = cursor
    ? tx`where (n.created_at, n.id) < (${cursor.t}::timestamptz, ${cursor.id}::uuid)`
    : tx``;
  const rows = await tx<Row[]>`
    select ${columns(tx)} from app.notice n ${after}
     order by n.created_at desc, n.id desc
     limit ${limit + 1}::int`;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(toItem),
    nextCursor:
      rows.length > limit && last ? encodeCursor({ t: last.created_micros, id: last.id }) : null,
  };
}

export async function getNotice(tx: Tx, noticeId: string): Promise<NoticeItem | null> {
  const rows = await tx<
    Row[]
  >`select ${columns(tx)} from app.notice n where n.id = ${noticeId}::uuid`;
  return rows[0] ? toItem(rows[0]) : null;
}

export async function markNoticeRead(tx: Tx, noticeId: string): Promise<void> {
  await tx`select app.mark_notice_read(${noticeId}::uuid)`;
}
