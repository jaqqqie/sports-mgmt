import { type NoticeItem, type NoticesResponse, PINNED_NOTICES_MAX } from "@sm/contracts";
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
  urgent: boolean;
  team_event_id: string | null;
  st_coach_team: boolean | null;
  st_child_id: string | null;
  st_event_exists: boolean | null;
  chat_report_id: string | null;
  chat_report_holder: boolean;
}

/** 012: the four chat kinds; only the first has a target (the report page), and only for a holder of chat_reports.manage. */
const CHAT_REPORT_KINDS: ReadonlySet<string> = new Set([
  "admin_chat_post_reported",
  "chat_report_closed",
  "staff_chat_report_closed",
  "admin_chat_report_closed",
]);

function chatReportTarget(r: Row): NoticeItem["target"] {
  if (
    r.kind === "admin_chat_post_reported" &&
    r.chat_report_id &&
    r.organization_id &&
    r.chat_report_holder
  )
    return { type: "chat_report", organizationId: r.organization_id, reportId: r.chat_report_id };
  return { type: "none" };
}

/** 011: the eight schedule kinds; their target comes from app.schedule_notice_target (research R17). */
const SCHEDULE_KINDS: ReadonlySet<string> = new Set([
  "schedule_event_added",
  "schedule_event_changed",
  "schedule_event_cancelled",
  "schedule_event_removed",
  "staff_schedule_event_added",
  "staff_schedule_event_changed",
  "staff_schedule_event_cancelled",
  "staff_schedule_event_removed",
]);

function scheduleTarget(r: Row): NoticeItem["target"] {
  const teamId = r.team_id;
  if (!teamId) return { type: "none" };
  // Added notices open the schedule, never the event (US5-4, contracts "Notices"), even when one event was added.
  const added = r.kind.endsWith("schedule_event_added");
  const eventId = !added && r.team_event_id && r.st_event_exists ? r.team_event_id : null;
  if (r.kind.startsWith("staff_")) {
    if (!r.st_coach_team) return { type: "none" };
    return eventId ? { type: "team_event", teamId, eventId } : { type: "team_schedule", teamId };
  }
  if (!r.st_child_id) return { type: "none" };
  return eventId
    ? { type: "child_event", childId: r.st_child_id, teamId, eventId }
    : { type: "child_schedule", childId: r.st_child_id, teamId };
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
  // The chat branch is first: an admin_chat_post_reported notice carries organization_id (would read as admin_org).
  if (CHAT_REPORT_KINDS.has(r.kind)) target = chatReportTarget(r);
  // The schedule branch is next: a staff schedule notice carries organization_id (would read as admin_org).
  else if (SCHEDULE_KINDS.has(r.kind)) target = scheduleTarget(r);
  else if (STAFF_KINDS.has(r.kind)) target = staffTarget(r);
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
    urgent: r.urgent,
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
  n.team_id, n.urgent, n.team_event_id, n.chat_report_id,
  coalesce(n.organization_id in (select authz.my_org_ids_holding('chat_reports.manage'::app.permission_key)), false) as chat_report_holder,
  st.coach_team as st_coach_team, st.child_id as st_child_id, st.event_exists as st_event_exists,
  coalesce(n.team_id in (select authz.my_team_ids_with('own_teams.read'::app.permission_key)), false) as in_my_team,
  (select count(*)::int from authz.my_team_ids_with('own_teams.read'::app.permission_key)) as my_teams_count`;

/** Only the schedule kinds call the function; other rows get nulls. */
const lateral = (tx: Tx) => tx`
  left join lateral (
    select t.coach_team, t.child_id, t.event_exists
      from app.schedule_notice_target(n.team_id, n.team_event_id) t
     where n.kind::text like '%schedule\_event\_%' and n.team_id is not null
  ) st on true`;

export async function listNotices(
  tx: Tx,
  limit: number,
  cursor: Cursor | null,
): Promise<NoticesResponse> {
  // 011: the pinned set is the unread urgent notices, newest first, at most 20. EVERY page leaves those ids out of `items`
  // (R6, FR-015); only the first page (no cursor) sends them. The page's ids and the pinned ids are chosen first, on the
  // table's own columns; the per-row columns and the schedule target then run on those rows only (T102).
  const after = cursor
    ? tx`and (n.created_at, n.id) < (${cursor.t}::text::timestamptz, ${cursor.id}::uuid)`
    : tx``;
  const rows = await tx<(Row & { pinned: boolean })[]>`
    with pin as (
      select n.id from app.notice n
       where n.urgent and n.read_at is null
       order by n.created_at desc, n.id desc
       limit ${PINNED_NOTICES_MAX}::int
    ), pg as (
      select n.id from app.notice n
       where n.id <> all(array(select id from pin)) ${after}
       order by n.created_at desc, n.id desc
       limit ${limit + 1}::int
    ), pick as (
      select id from pg
      union all
      select id from pin where ${cursor === null}::boolean
    )
    select ${columns(tx)}, (n.id in (select id from pin)) as pinned
      from app.notice n ${lateral(tx)}
     where n.id in (select id from pick)
     order by n.created_at desc, n.id desc`;
  const pinnedRows = rows.filter((r) => r.pinned);
  const itemRows = rows.filter((r) => !r.pinned);
  const page = itemRows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    ...(cursor ? {} : { pinned: pinnedRows.map(toItem) }),
    items: page.map(toItem),
    nextCursor:
      itemRows.length > limit && last
        ? encodeCursor({ t: last.created_micros, id: last.id })
        : null,
  };
}

export async function getNotice(tx: Tx, noticeId: string): Promise<NoticeItem | null> {
  const rows = await tx<
    Row[]
  >`select ${columns(tx)} from app.notice n ${lateral(tx)} where n.id = ${noticeId}::uuid`;
  return rows[0] ? toItem(rows[0]) : null;
}

export async function markNoticeRead(tx: Tx, noticeId: string): Promise<void> {
  await tx`select app.mark_notice_read(${noticeId}::uuid)`;
}
