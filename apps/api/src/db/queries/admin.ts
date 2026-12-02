import {
  type AdminAcceptance,
  type AdminDetail,
  type AdminInviteLookupResponse,
  type AdminInviteRow,
  type AdminRow,
  ORG_AUDIT_ACTIONS,
  type OrgActivityItem,
  type OrgActivityResponse,
  type OrgDetail,
  type OrgSummary,
} from "@sm/contracts";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { type Cursor, encodeCursor, MICROS_FORMAT } from "./cursor.js";
import { seasonsSummary } from "./seasons.js";

/** Admins plus open invites per org (FR-018). The database enforces it; the page only reports it. */
export const MAX_ADMINS_AND_INVITES = 10;
const OPERATOR_NAME = "Sports app team";

// ---------------------------------------------------------------------------------------------------------------
// The gate (contracts/api.md "Order of refusals on admin routes")
// ---------------------------------------------------------------------------------------------------------------

/**
 * Not an active admin of the org -> 404 `not_found` (existence never revealed); admin without a fresh check ->
 * 403 `mfa_required`. The commands repeat both checks themselves (data-model §5.1); this gate is for the plain
 * SELECT routes, where RLS would otherwise answer an unchecked admin with zero rows.
 */
export async function requireOrgAdminMfa(tx: Tx, orgId: string): Promise<void> {
  const rows = await tx<{ is_admin: boolean; fresh: boolean }[]>`
    select authz.is_org_admin(${orgId}::uuid) as is_admin, authz.mfa_fresh() as fresh`;
  const r = rows[0];
  if (!r?.is_admin) throw ApiProblem.of("not_found");
  if (!r.fresh) throw ApiProblem.of("mfa_required");
}

// ---------------------------------------------------------------------------------------------------------------
// Invitee side
// ---------------------------------------------------------------------------------------------------------------

interface LookupRow {
  state: string;
  invite_id: string | null;
  inviter_kind: "adult" | "operator" | null;
  inviter_first_name: string | null;
  org_name: string | null;
  league_name: string | null;
  needs_confirmation: boolean | null;
}

/** FR-014: only a valid link reveals anything. Every other state is a bare state. */
export async function lookupAdminInvite(
  tx: Tx,
  tokenHash: Buffer,
): Promise<AdminInviteLookupResponse> {
  const rows = await tx<LookupRow[]>`select * from app.lookup_admin_invite(${tokenHash}::bytea)`;
  const r = rows[0];
  if (
    r?.state === "valid" &&
    r.invite_id &&
    r.org_name !== null &&
    r.league_name !== null &&
    r.needs_confirmation !== null
  ) {
    const inviter =
      r.inviter_kind === "operator"
        ? ({ kind: "operator" } as const)
        : ({ kind: "adult", firstName: r.inviter_first_name ?? "" } as const);
    return {
      state: "valid",
      inviteId: r.invite_id,
      inviter,
      orgName: r.org_name,
      leagueName: r.league_name,
      needsConfirmation: r.needs_confirmation,
    };
  }
  if (r?.state === "already_admin") return { state: "already_admin" };
  if (r?.state === "own_invite") return { state: "own_invite" };
  return { state: "invalid" };
}

export async function acceptAdminInvite(
  tx: Tx,
  tokenHash: Buffer,
): Promise<"admin" | "awaiting_confirmation" | "already_admin"> {
  const rows = await tx<
    { state: string }[]
  >`select app.accept_admin_invite(${tokenHash}::bytea) as state`;
  const s = rows[0]?.state;
  return s === "admin" || s === "already_admin" ? s : "awaiting_confirmation";
}

export async function declineAdminInvite(tx: Tx, tokenHash: Buffer): Promise<void> {
  await tx`select app.decline_admin_invite(${tokenHash}::bytea)`;
}

// ---------------------------------------------------------------------------------------------------------------
// Org list and page
// ---------------------------------------------------------------------------------------------------------------

/**
 * `GET /v1/admin/orgs`: not an admin anywhere -> `[]`; an admin without a fresh check -> 403 (an empty list
 * would be ambiguous). RLS limits the rows to my orgs and my leagues.
 */
export async function listOrgs(tx: Tx): Promise<OrgSummary[]> {
  const gate = await tx<{ roles: number; fresh: boolean }[]>`
    select (select count(*)::int from authz.my_admin_org_ids()) as roles, authz.mfa_fresh() as fresh`;
  const g = gate[0];
  if (!g || g.roles === 0) return [];
  if (!g.fresh) throw ApiProblem.of("mfa_required");
  const rows = await tx<{ id: string; name: string; league_id: string; league_name: string }[]>`
    select o.id, o.name, l.id as league_id, l.name as league_name
      from app.organization o join app.league l on l.id = o.league_id
     order by o.name, o.id`;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    league: { id: r.league_id, name: r.league_name },
  }));
}

interface AdminRowDb {
  membership_id: string;
  adult_id: string;
  first_name: string;
  last_name: string;
  is_me: boolean;
  started_at: Date;
  has_factor: boolean;
}

const toAdminRow = (r: AdminRowDb): AdminRow => ({
  membershipId: r.membership_id,
  adultId: r.adult_id,
  firstName: r.first_name,
  lastName: r.last_name,
  isMe: r.is_me,
  since: r.started_at.toISOString(),
  secondStep: r.has_factor ? "set_up" : "not_set_up",
});

/** Names only, never contact details (FR-024). Active admins of the org, sorted by first and last name. */
async function adminRows(tx: Tx, orgId: string, membershipId?: string): Promise<AdminRowDb[]> {
  const only = membershipId ? tx`and m.id = ${membershipId}::uuid` : tx``;
  return tx<AdminRowDb[]>`
    select m.id as membership_id, m.adult_id, a.first_name, a.last_name,
           (m.adult_id = authz.current_adult_id()) as is_me, m.started_at,
           exists (select 1 from app.mfa_factor f where f.adult_id = m.adult_id and f.status = 'active') as has_factor
      from app.membership m join app.adult a on a.id = m.adult_id
     where m.organization_id = ${orgId}::uuid and m.status = 'active' ${only}
     order by a.first_name, a.last_name, m.id`;
}

interface InviteRowDb {
  id: string;
  invitee_name: string;
  status: "pending" | "awaiting_confirmation";
  expires_at: Date;
  inviter_name: string | null;
  inviter_kind: "adult" | "operator";
}

export async function openInviteRows(tx: Tx, orgId: string): Promise<AdminInviteRow[]> {
  const rows = await tx<InviteRowDb[]>`
    select i.id, i.invitee_name, i.effective_status as status, i.inviter_kind,
           case when i.effective_status = 'awaiting_confirmation' then i.acceptance_expires_at else i.expires_at end as expires_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = i.invited_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.invite_id = i.id and e.action = 'admin_invite.created' limit 1)) as inviter_name
      from app.admin_invite_v i
     where i.organization_id = ${orgId}::uuid
       and i.effective_status in ('pending', 'awaiting_confirmation')
     order by i.created_at, i.id`;
  return rows.map(toInviteRow);
}

function toInviteRow(r: InviteRowDb): AdminInviteRow {
  return {
    inviteId: r.id,
    inviteeName: r.invitee_name,
    status: r.status,
    expiresAt: r.expires_at.toISOString(),
    inviterName: r.inviter_kind === "operator" ? OPERATOR_NAME : (r.inviter_name ?? "An admin"),
  };
}

/** One invite as the pending row the app shows after creating it. */
export async function readInviteRow(tx: Tx, inviteId: string): Promise<AdminInviteRow> {
  const rows = await tx<InviteRowDb[]>`
    select i.id, i.invitee_name, i.effective_status as status, i.inviter_kind, i.expires_at,
           (select a.first_name || ' ' || a.last_name from app.adult a where a.id = i.invited_by_adult_id) as inviter_name
      from app.admin_invite_v i where i.id = ${inviteId}::uuid`;
  return toInviteRow(rows[0] as InviteRowDb);
}

export async function myFirstName(tx: Tx): Promise<string> {
  const rows = await tx<{ first_name: string }[]>`
    select first_name from app.adult where id = authz.current_adult_id()`;
  return rows[0]?.first_name ?? "";
}

/** The org page (5A). The caller has passed `requireOrgAdminMfa`. Null when the org row is not readable. */
export async function getOrgDetail(tx: Tx, orgId: string): Promise<OrgDetail | null> {
  const orgs = await tx<{ id: string; name: string; league_id: string; league_name: string }[]>`
    select o.id, o.name, l.id as league_id, l.name as league_name
      from app.organization o join app.league l on l.id = o.league_id
     where o.id = ${orgId}::uuid`;
  const org = orgs[0];
  if (!org) return null;
  const admins = (await adminRows(tx, orgId)).map(toAdminRow);
  const openInvites = await openInviteRows(tx, orgId);
  const activity = (await listOrgActivity(tx, orgId, 5, null)).items;
  const used = admins.length + openInvites.length;
  return {
    id: org.id,
    name: org.name,
    league: { id: org.league_id, name: org.league_name },
    admins,
    openInvites,
    limits: { maxAdminsAndInvites: MAX_ADMINS_AND_INVITES, used },
    activity,
    can: { invite: used < MAX_ADMINS_AND_INVITES, leave: admins.length > 1 },
    seasons: await seasonsSummary(tx, orgId),
  };
}

/** The org a membership belongs to, readable only inside a fresh check. Null for an unknown id. */
export async function membershipOrgId(tx: Tx, membershipId: string): Promise<string | null> {
  const rows = await tx<{ organization_id: string }[]>`
    select organization_id from app.membership where id = ${membershipId}::uuid`;
  return rows[0]?.organization_id ?? null;
}

/** The membership must belong to the org in the path, else it looks like any unknown id (404). */
export async function requireMembershipInOrg(
  tx: Tx,
  orgId: string,
  membershipId: string,
): Promise<void> {
  if ((await membershipOrgId(tx, membershipId)) !== orgId) throw ApiProblem.of("not_found");
}

export async function getAdminDetail(
  tx: Tx,
  orgId: string,
  membershipId: string,
): Promise<AdminDetail | null> {
  const row = (await adminRows(tx, orgId, membershipId))[0];
  if (!row) return null;
  const count = await tx<{ n: number }[]>`
    select count(*)::int as n from app.membership
     where organization_id = ${orgId}::uuid and status = 'active'`;
  const activeAdmins = count[0]?.n ?? 0;
  const base = toAdminRow(row);
  return {
    ...base,
    can: {
      remove: !base.isMe,
      resetSecondStep: !base.isMe && base.secondStep === "set_up",
      leave: base.isMe && activeAdmins > 1,
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------------------------

export async function createAdminInvite(
  tx: Tx,
  input: {
    orgId: string;
    inviteeName: string;
    contactKind: "email" | "phone";
    contactValue: string;
    tokenHash: Buffer;
  },
): Promise<{ invite: AdminInviteRow; inviterFirstName: string }> {
  const rows = await tx<{ id: string }[]>`
    select app.create_admin_invite(${input.orgId}::uuid, ${input.inviteeName}::text,
                                   ${input.contactKind}::app.contact_kind, ${input.contactValue}::text,
                                   ${input.tokenHash}::bytea) as id`;
  const invite = await readInviteRow(tx, (rows[0] as { id: string }).id);
  return { invite, inviterFirstName: await myFirstName(tx) };
}

export async function reshareAdminInvite(
  tx: Tx,
  inviteId: string,
  tokenHash: Buffer,
): Promise<{ expiresAt: string; inviterFirstName: string }> {
  await tx`select app.reshare_admin_invite(${inviteId}::uuid, ${tokenHash}::bytea)`;
  const invite = await readInviteRow(tx, inviteId);
  return { expiresAt: invite.expiresAt, inviterFirstName: await myFirstName(tx) };
}

export async function revokeAdminInvite(tx: Tx, inviteId: string): Promise<void> {
  await tx`select app.revoke_admin_invite(${inviteId}::uuid)`;
}

interface AcceptanceRow {
  invite_id: string;
  organization_id: string;
  org_name: string;
  invitee_name: string;
  contact_kind: "email" | "phone";
  contact_value: string;
  accepter_first_name: string;
  accepter_last_name: string;
  accepter_email: string;
  accepted_at: Date;
  acceptance_expires_at: Date;
}

/** The one place an accepter's sign-in email is shown to others (FR-016, FR-024). */
export async function getAdminAcceptance(
  tx: Tx,
  inviteId: string,
): Promise<AdminAcceptance | null> {
  const rows = await tx<AcceptanceRow[]>`
    select * from app.get_admin_acceptance(${inviteId}::uuid)`;
  const r = rows[0];
  if (!r) return null;
  return {
    inviteId: r.invite_id,
    organization: { id: r.organization_id, name: r.org_name },
    inviteeName: r.invitee_name,
    intendedContact: { kind: r.contact_kind, value: r.contact_value },
    accepter: {
      firstName: r.accepter_first_name,
      lastName: r.accepter_last_name,
      email: r.accepter_email,
    },
    acceptedAt: r.accepted_at.toISOString(),
    expiresAt: r.acceptance_expires_at.toISOString(),
  };
}

/** Returns the new membership id. */
export async function confirmAdminAcceptance(tx: Tx, inviteId: string): Promise<string> {
  const rows = await tx<{ id: string }[]>`
    select app.confirm_admin_acceptance(${inviteId}::uuid) as id`;
  return (rows[0] as { id: string }).id;
}

export async function rejectAdminAcceptance(tx: Tx, inviteId: string): Promise<void> {
  await tx`select app.reject_admin_acceptance(${inviteId}::uuid)`;
}

export async function removeAdmin(tx: Tx, membershipId: string): Promise<void> {
  await tx`select app.remove_admin(${membershipId}::uuid)`;
}

export async function leaveOrg(tx: Tx, orgId: string): Promise<void> {
  await tx`select app.leave_org(${orgId}::uuid)`;
}

/** The gotrue factor to delete once this transaction has committed (research R7). */
export async function resetAdminMfa(
  tx: Tx,
  membershipId: string,
): Promise<{ adultId: string; authFactorId: string } | null> {
  const rows = await tx<{ adult_id: string; auth_factor_id: string }[]>`
    select * from app.reset_admin_mfa(${membershipId}::uuid)`;
  const r = rows[0];
  return r ? { adultId: r.adult_id, authFactorId: r.auth_factor_id } : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Org activity (FR-022): audit.entry only, under RLS
// ---------------------------------------------------------------------------------------------------------------

interface ActivityRow {
  id: string;
  occurred_at: Date;
  at_micros: string;
  actor_kind: "adult" | "system" | "operator";
  actor_display_name: string | null;
  is_me: boolean;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  subject_name: string | null;
}

const KNOWN_ACTIONS: ReadonlySet<string> = new Set(ORG_AUDIT_ACTIONS);
const MFA_METHODS = new Set(["passkey", "totp"]);
const asText = (v: unknown): string | null => (typeof v === "string" ? v : null);

function methodOf(r: ActivityRow): OrgActivityItem["method"] {
  switch (r.action) {
    case "admin.mfa_enrolled": {
      const kind = asText(r.after?.kind) ?? asText(r.after?.method);
      return kind !== null && MFA_METHODS.has(kind) ? (kind as "passkey" | "totp") : null;
    }
    case "admin.mfa_reset":
      return r.actor_kind === "operator" ? "operator" : "co_admin";
    default:
      return null;
  }
}

function toActivityItem(r: ActivityRow): OrgActivityItem {
  const renamed = r.action === "org.renamed" || r.action === "league.renamed";
  return {
    id: r.id,
    at: r.occurred_at.toISOString(),
    actor:
      r.actor_kind === "operator"
        ? { kind: "operator" }
        : r.actor_kind === "system"
          ? { kind: "system" }
          : { kind: "adult", name: r.actor_display_name ?? "", isMe: r.is_me },
    action: r.action as OrgActivityItem["action"],
    subject: r.subject_name ? { name: r.subject_name } : null,
    changes: renamed
      ? [{ field: "name", before: asText(r.before?.name), after: asText(r.after?.name) }]
      : r.action === "team.updated"
        ? teamChanges(r)
        : seasonChanges(r),
    method: methodOf(r),
    ...teamParts(r),
    ...seasonParts(r),
  };
}

// 004 (data-model §3.4, contracts/api.md "Org activity"): season and division entries carry their names and the
// changed values in the audit payloads.

type ActivityChange = OrgActivityItem["changes"][number];
type ActivityValue = NonNullable<ActivityChange["after"]>;

const SEASON_CHANGE_FIELDS = new Set(["name", "sport", "startDate", "endDate", "ageAsOf"]);
const DIVISION_CHANGE_FIELDS = new Set(["name", "range", "weightLimitLb"]);
const isDivisionBasis = (v: unknown): v is "grade" | "age" => v === "grade" || v === "age";

function plainValue(v: unknown): ActivityValue | null {
  return typeof v === "string" || (typeof v === "number" && Number.isInteger(v)) ? v : null;
}

function rangeValue(side: Record<string, unknown> | null): ActivityValue | null {
  const from = side?.rangeFrom;
  const to = side?.rangeTo;
  return isDivisionBasis(side?.basis) && Number.isInteger(from) && Number.isInteger(to)
    ? { basis: side.basis, from: from as number, to: to as number }
    : null;
}

/** `changes` of `season.updated` and `division.updated`, from `after.changedFields`; `basis/rangeFrom/rangeTo` fold into `range`. */
function seasonChanges(r: ActivityRow): ActivityChange[] {
  const allowed =
    r.action === "season.updated"
      ? SEASON_CHANGE_FIELDS
      : r.action === "division.updated"
        ? DIVISION_CHANGE_FIELDS
        : null;
  const fields = r.after?.changedFields;
  if (!allowed || !Array.isArray(fields)) return [];
  const out: ActivityChange[] = [];
  for (const f of fields) {
    if (typeof f !== "string" || !allowed.has(f)) continue;
    const field = f as ActivityChange["field"];
    out.push(
      f === "range"
        ? { field, before: rangeValue(r.before), after: rangeValue(r.after) }
        : { field, before: plainValue(r.before?.[f]), after: plainValue(r.after?.[f]) },
    );
  }
  return out;
}

/** `changes` of `team.updated` (005): the name and the division, from `after.changedFields`. */
function teamChanges(r: ActivityRow): ActivityChange[] {
  const fields = r.after?.changedFields;
  if (!Array.isArray(fields)) return [];
  const out: ActivityChange[] = [];
  if (fields.includes("name")) {
    out.push({
      field: "name",
      before: plainValue(r.before?.name),
      after: plainValue(r.after?.name),
    });
  }
  if (fields.includes("division")) {
    out.push({
      field: "division",
      before: plainValue(r.before?.divisionName),
      after: plainValue(r.after?.divisionName),
    });
  }
  return out;
}

/** The team's name for the five team actions (005, contracts/api.md "Org activity"); other actions carry none. */
function teamParts(r: ActivityRow): Pick<OrgActivityItem, "team"> {
  if (!r.action.startsWith("team.")) return { team: null };
  const name = asText(r.after?.teamName) ?? asText(r.after?.name) ?? asText(r.before?.name);
  return { team: name === null ? null : { name } };
}

function seasonParts(r: ActivityRow): Pick<OrgActivityItem, "season" | "division" | "copied"> {
  const isSeason = r.action.startsWith("season.");
  const isDivision = r.action.startsWith("division.");
  const isTeam = r.action.startsWith("team.");
  if (!isSeason && !isDivision && !isTeam) return { season: null, division: null, copied: null };
  const seasonName =
    asText(r.after?.seasonName) ??
    asText(r.before?.seasonName) ??
    (isTeam ? null : (asText(r.after?.name) ?? asText(r.before?.name)));
  const divisionName = isDivision
    ? (asText(r.after?.divisionName) ?? asText(r.after?.name) ?? asText(r.before?.name))
    : isTeam
      ? (asText(r.after?.divisionName) ?? asText(r.before?.divisionName))
      : null;
  const from = r.action === "season.created" ? r.after?.copiedFrom : null;
  const copiedFrom = from && typeof from === "object" ? (from as Record<string, unknown>) : null;
  const fromName = asText(copiedFrom?.name);
  const count = copiedFrom?.divisionCount;
  const teamCount = copiedFrom?.teamCount;
  return {
    season: seasonName === null ? null : { name: seasonName },
    division: divisionName === null ? null : { name: divisionName },
    copied:
      fromName !== null && typeof count === "number" && Number.isInteger(count)
        ? {
            fromName,
            divisionCount: count,
            teamCount:
              typeof teamCount === "number" && Number.isInteger(teamCount) && teamCount > 0
                ? teamCount
                : 0,
          }
        : null,
  };
}

/**
 * The org's activity, newest first, keyset on `(occurred_at, id)`. RLS limits `audit.entry` to the orgs I
 * administer under a fresh check. Subject name: the live name when I can still read that adult, else the name
 * they acted under in this org's entries, else the invitee's name.
 */
export async function listOrgActivity(
  tx: Tx,
  orgId: string,
  limit: number,
  cursor: Cursor | null,
): Promise<OrgActivityResponse> {
  const after = cursor
    ? tx`and (e.occurred_at, e.id) < (${cursor.t}::timestamptz, ${cursor.id}::bigint)`
    : tx``;
  const rows = await tx<ActivityRow[]>`
    select e.id::text as id, e.occurred_at,
           to_char(e.occurred_at at time zone 'utc', ${MICROS_FORMAT}::text) as at_micros,
           e.actor_kind, e.actor_display_name,
           (e.actor_adult_id is not null and e.actor_adult_id = authz.current_adult_id()) as is_me,
           e.action, e.before, e.after,
           coalesce(
             (select a.first_name || ' ' || a.last_name from app.adult a where a.id = e.subject_adult_id),
             (select x.actor_display_name from audit.entry x
               where x.actor_adult_id = e.subject_adult_id and x.organization_ids @> array[${orgId}::uuid]
               order by x.id desc limit 1),
             (select i.invitee_name from app.admin_invite_v i where i.id = e.invite_id),
             e.after ->> 'inviteeName') as subject_name
      from audit.entry e
     where e.organization_ids @> array[${orgId}::uuid] ${after}
     order by e.occurred_at desc, e.id desc
     limit ${limit + 1}::int`;
  const page = rows.slice(0, limit).filter((r) => KNOWN_ACTIONS.has(r.action));
  const lastRow = rows[Math.min(limit, rows.length) - 1];
  return {
    items: page.map(toActivityItem),
    nextCursor:
      rows.length > limit && lastRow
        ? encodeCursor({ t: lastRow.at_micros, id: lastRow.id })
        : null,
  };
}
