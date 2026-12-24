import {
  type AdminInviteLookupResponse,
  type LeagueActivityItem,
  type LeagueActivityResponse,
  type LeagueDetail,
  type LeagueSummary,
  PERMISSION_KEYS,
  type PermissionKey,
} from "@sm/contracts";
import type { Tx } from "../pool.js";
import { approvalOf } from "./approval.js";
import { type Cursor, encodeCursor } from "./cursor.js";
import { listingChanges } from "./listingActivity.js";

/**
 * 008b league reads (data-model §7). Everything about a league's people and activity comes through the
 * `app.league_*` definer functions or RLS-limited tables; league activity is never read from `audit.entry`
 * directly (that table has no league policy: a league admin must not see any org's ids or members).
 */

// ---------------------------------------------------------------------------------------------------------------
// Invitee side
// ---------------------------------------------------------------------------------------------------------------

/** `app.invite_target(hash)`: `'league'`, `'org'` or null (unknown). Needs an actor. */
export async function inviteTarget(tx: Tx, tokenHash: Buffer): Promise<"league" | "org" | null> {
  const rows = await tx<{ target: string | null }[]>`
    select app.invite_target(${tokenHash}::bytea) as target`;
  const t = rows[0]?.target;
  return t === "league" || t === "org" ? t : null;
}

interface LeagueLookupRow {
  state: string;
  invite_id: string | null;
  inviter_kind: "adult" | "operator" | null;
  inviter_first_name: string | null;
  league_name: string | null;
  role_label: string | null;
  role_description: string | null;
  masked_email: string | null;
}

/** Only a valid link reveals anything; every other state is a bare state (as 002 FR-014). */
export async function lookupLeagueInvite(
  tx: Tx,
  tokenHash: Buffer,
): Promise<AdminInviteLookupResponse> {
  const rows = await tx<LeagueLookupRow[]>`
    select * from app.lookup_league_invite(${tokenHash}::bytea)`;
  const r = rows[0];
  if (
    r?.state === "valid" &&
    r.invite_id &&
    r.league_name !== null &&
    r.role_label !== null &&
    r.role_description !== null
  ) {
    return {
      state: "valid_league",
      inviteId: r.invite_id,
      inviter:
        r.inviter_kind === "adult"
          ? { kind: "adult", firstName: r.inviter_first_name ?? "" }
          : { kind: "operator" },
      leagueName: r.league_name,
      role: {
        label: r.role_label,
        description: r.role_description,
      },
    };
  }
  if (r?.state === "already_admin") {
    return r.role_label !== null
      ? { state: "already_league_admin", role: { label: r.role_label } }
      : { state: "already_league_admin" };
  }
  if (r?.state === "no_email") return { state: "no_email" };
  if (r?.state === "wrong_address" && r.masked_email) {
    return { state: "wrong_address", maskedEmail: r.masked_email };
  }
  return { state: "invalid" };
}

export async function acceptLeagueInvite(
  tx: Tx,
  tokenHash: Buffer,
): Promise<"admin" | "already_league_admin"> {
  const rows = await tx<
    { state: string }[]
  >`select app.accept_league_invite(${tokenHash}::bytea) as state`;
  return rows[0]?.state === "already_admin" ? "already_league_admin" : "admin";
}

export async function declineLeagueInvite(tx: Tx, tokenHash: Buffer): Promise<void> {
  await tx`select app.decline_league_invite(${tokenHash}::bytea)`;
}

// ---------------------------------------------------------------------------------------------------------------
// List and page
// ---------------------------------------------------------------------------------------------------------------

/**
 * `GET /v1/admin/leagues`: no league-area permission held -> `[]`. Leagues by name, then id.
 */
export async function listLeagues(tx: Tx): Promise<LeagueSummary[]> {
  const rows = await tx<
    { id: string; name: string; member_org_count: number; role_labels: string[] }[]
  >`
    select l.id, l.name,
           (select count(*)::int from app.league_member_orgs(l.id)) as member_org_count,
           array(select r.label
                   from app.league_membership m join app.role r on r.key = m.role
                  where m.league_id = l.id and m.adult_id = authz.current_adult_id() and m.status = 'active'
                  order by r.sort_order, r.key) as role_labels
      from app.league l
     where l.id in (select authz.my_league_area_ids())
     order by l.name, l.id`;
  return rows
    .filter((r) => r.role_labels.length > 0)
    .map((r) => ({
      id: r.id,
      name: r.name,
      memberOrgCount: r.member_org_count,
      roleLabels: r.role_labels,
    }));
}

/** The league's detail; the caller has passed `requireLeaguePermission(..., 'league.read')`. Null when unreadable. */
export async function getLeagueDetail(tx: Tx, leagueId: string): Promise<LeagueDetail | null> {
  const leagues = await tx<{ id: string; name: string }[]>`
    select id, name from app.league where id = ${leagueId}::uuid`;
  const league = leagues[0];
  if (!league) return null;
  const usable = await tx<{ name: PermissionKey }[]>`
    select p.key::text as name from app.permission p
     where p.area = 'league' and authz.has_league_permission(${leagueId}::uuid, p.key)`;
  const held = new Set<string>(usable.map((r) => r.name));
  const permissions = PERMISSION_KEYS.filter((k) => held.has(k));
  const has = (p: PermissionKey) => permissions.includes(p);

  const members = await tx<
    {
      org_id: string;
      org_name: string;
      admin_state: "none" | "invited" | null;
      invitee_name: string | null;
    }[]
  >`select org_id, org_name, admin_state, invitee_name from app.league_member_orgs(${leagueId}::uuid)`;
  const admins = has("league_admins.read")
    ? await tx<
        {
          membership_id: string;
          first_name: string;
          last_name: string;
          role_label: string;
          started_at: Date;
          is_me: boolean;
        }[]
      >`select membership_id, first_name, last_name, role_label, started_at, is_me
          from app.league_admins(${leagueId}::uuid)`
    : [];
  const invites = has("league_admins.read")
    ? await tx<{ id: string; invitee_name: string; created_at: Date; expires_at: Date }[]>`
        select i.id, i.invitee_name, i.created_at, i.expires_at
          from app.league_invite i
         where i.league_id = ${leagueId}::uuid and i.status = 'pending' and i.expires_at > now()
         order by i.created_at, i.id`
    : [];
  const activity = has("league_activity.read")
    ? (await listLeagueActivity(tx, leagueId, 5, null)).items
    : [];
  return {
    id: league.id,
    name: league.name,
    memberOrgCount: members.length,
    members: members.map((m) => ({
      id: m.org_id,
      name: m.org_name,
      admin: m.admin_state === null ? null : { state: m.admin_state, inviteeName: m.invitee_name },
    })),
    admins: admins.map((a) => ({
      membershipId: a.membership_id,
      firstName: a.first_name,
      lastName: a.last_name,
      isMe: a.is_me,
      since: a.started_at.toISOString(),
      roleLabel: a.role_label,
    })),
    openInvites: invites.map((i) => ({
      inviteId: i.id,
      inviteeName: i.invitee_name,
      createdAt: i.created_at.toISOString(),
      expiresAt: i.expires_at.toISOString(),
    })),
    activity,
    permissions,
    approval: await approvalOf(tx, "league", leagueId),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Activity (FR-012): `app.league_activity` only
// ---------------------------------------------------------------------------------------------------------------

interface LeagueActivityRow {
  entry_id: string;
  occurred_at: Date;
  at_iso: string;
  action: LeagueActivityItem["action"];
  actor_kind: "adult" | "system" | "operator";
  actor_name: string | null;
  actor_is_me: boolean;
  actor_elsewhere: boolean;
  subject_name: string | null;
  role_label: string | null;
  org_name: string | null;
  name_before: string | null;
  name_after: string | null;
  league_before: string | null;
  league_after: string | null;
  mfa_kind: string | null;
}

function toLeagueActivityItem(r: LeagueActivityRow): LeagueActivityItem {
  const changes: LeagueActivityItem["changes"] =
    r.action === "league.listing_changed"
      ? // 046: the function's name_* hold the visibility and its league_* the town.
        listingChanges(
          { visibility: r.name_before, town: r.league_before },
          { visibility: r.name_after, town: r.league_after },
        )
      : r.action === "league.renamed" || r.action === "league.sent_again"
        ? [{ field: "name", before: r.name_before, after: r.name_after }]
        : r.action === "org.league_changed" || r.action === "org.created"
          ? [{ field: "league", before: r.league_before, after: r.league_after }]
          : [];
  const method: LeagueActivityItem["method"] =
    r.action === "admin.mfa_enrolled"
      ? r.mfa_kind === "passkey" || r.mfa_kind === "totp"
        ? r.mfa_kind
        : null
      : r.action === "admin.mfa_reset"
        ? r.actor_kind === "operator"
          ? "operator"
          : "co_admin"
        : null;
  return {
    id: r.entry_id,
    at: r.occurred_at.toISOString(),
    actor:
      r.actor_kind === "operator"
        ? { kind: "operator" }
        : r.actor_elsewhere
          ? { kind: "elsewhere" }
          : r.actor_kind === "system"
            ? { kind: "system" }
            : { kind: "adult", name: r.actor_name ?? "", isMe: r.actor_is_me },
    action: r.action,
    subject: r.subject_name ? { name: r.subject_name } : null,
    org: r.org_name !== null ? { name: r.org_name } : null,
    changes,
    method,
    role: r.role_label !== null ? { label: r.role_label } : null,
  };
}

/** The league's activity, newest first, keyset on `(occurred_at, id)` from the function's `at_iso`/`entry_id`. */
export async function listLeagueActivity(
  tx: Tx,
  leagueId: string,
  limit: number,
  cursor: Cursor | null,
): Promise<LeagueActivityResponse> {
  const rows = await tx<LeagueActivityRow[]>`
    select entry_id::text as entry_id, occurred_at, at_iso, action, actor_kind, actor_name, actor_is_me,
           actor_elsewhere, subject_name, role_label, org_name, name_before, name_after, league_before,
           league_after, mfa_kind
      from app.league_activity(${leagueId}::uuid, ${cursor?.t ?? null}::text::timestamptz,
                               ${cursor?.id ?? null}::bigint, ${limit + 1}::int)`;
  const page = rows.slice(0, limit);
  const lastRow = rows[Math.min(limit, rows.length) - 1];
  return {
    items: page.map(toLeagueActivityItem),
    nextCursor:
      rows.length > limit && lastRow
        ? encodeCursor({ t: lastRow.at_iso, id: lastRow.entry_id })
        : null,
  };
}
