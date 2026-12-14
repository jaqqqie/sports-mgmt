import {
  type AdminAcceptance,
  type AdminDetail,
  type AdminInviteLookupResponse,
  type AdminRow,
  ORG_AUDIT_ACTIONS,
  type OrgActivityItem,
  type OrgActivityResponse,
  type OrgDetail,
  type OrgSummary,
  type StaffInviteRow,
  type TeamPosition,
} from "@sm/contracts";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { teamNamesOf } from "./activity.js";
import { permissionsIn } from "./authz.js";
import { type Cursor, encodeCursor, MICROS_FORMAT } from "./cursor.js";
import { openInviteRows, readInvite, toAdminInviteRow } from "./invite-rows.js";
import { orgToday, seasonsSummary } from "./seasons.js";
import { staffSummary } from "./staff.js";

/** Admins plus open invites per org (FR-018). The database enforces it; the page only reports it. */
export const MAX_ADMINS_AND_INVITES = 10;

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
  role_key: string | null;
  role_label: string | null;
  role_needs_mfa: boolean | null;
  role_is_admin: boolean | null;
  role_description: string | null;
  role_scope: string | null;
  team_name: string | null;
  season_name: string | null;
  position_label: string | null;
}

/** FR-014: only a valid link reveals anything. Every other state is a bare state. */
export async function lookupAdminInvite(
  tx: Tx,
  tokenHash: Buffer,
): Promise<AdminInviteLookupResponse> {
  const rows = await tx<LookupRow[]>`
    select l.*, x.description as role_description, x.scope::text as role_scope
      from app.lookup_admin_invite(${tokenHash}::bytea) l
      left join app.role x on x.key = l.role_key`;
  const r = rows[0];
  if (
    r?.state === "valid" &&
    r.invite_id &&
    r.org_name !== null &&
    r.needs_confirmation !== null &&
    r.role_key !== null &&
    r.role_label !== null &&
    r.role_description !== null &&
    r.role_scope !== null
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
      role: {
        key: r.role_key,
        label: r.role_label,
        description: r.role_description,
        needsMfa: r.role_needs_mfa === true,
        isAdmin: r.role_is_admin === true,
        scope: r.role_scope === "org" ? "org" : "team",
      },
      team:
        r.team_name !== null && r.season_name !== null
          ? { name: r.team_name, seasonName: r.season_name, positionLabel: r.position_label }
          : null,
    };
  }
  // 007: names the role they already hold when the lookup returns it, so the screen reads "already a registrar".
  if (r?.state === "already_admin") {
    return r.role_key !== null && r.role_label !== null
      ? {
          state: "already_admin",
          role: { key: r.role_key, label: r.role_label, isAdmin: r.role_is_admin === true },
        }
      : { state: "already_admin" };
  }
  if (r?.state === "already_on_team") return { state: "already_on_team" };
  if (r?.state === "own_invite") return { state: "own_invite" };
  return { state: "invalid" };
}

export async function acceptAdminInvite(
  tx: Tx,
  tokenHash: Buffer,
): Promise<"admin" | "awaiting_confirmation" | "already_admin" | "already_on_team"> {
  const rows = await tx<
    { state: string }[]
  >`select app.accept_admin_invite(${tokenHash}::bytea) as state`;
  const s = rows[0]?.state;
  return s === "admin" || s === "already_admin" || s === "already_on_team"
    ? s
    : "awaiting_confirmation";
}

export async function declineAdminInvite(tx: Tx, tokenHash: Buffer): Promise<void> {
  await tx`select app.decline_admin_invite(${tokenHash}::bytea)`;
}

// ---------------------------------------------------------------------------------------------------------------
// Org list and page
// ---------------------------------------------------------------------------------------------------------------

/**
 * `GET /v1/admin/orgs`: no admin-area permission anywhere -> `[]`; some held but none usable (no fresh second
 * step) -> 403 (an empty list would be ambiguous). Only the orgs where I hold an admin-area permission are listed.
 */
export async function listOrgs(tx: Tx): Promise<OrgSummary[]> {
  const gate = await tx<{ held: number; usable: number }[]>`
    select (select count(*)::int from authz.my_admin_area_org_ids()) as held,
           (select count(*)::int from authz.my_admin_area_org_ids_mfa()) as usable`;
  const g = gate[0];
  if (!g || g.held === 0) return [];
  if (g.usable === 0) throw ApiProblem.of("mfa_required");
  const rows = await tx<
    { id: string; name: string; league_id: string | null; league_name: string | null }[]
  >`
    select o.id, o.name, l.id as league_id, l.name as league_name
      from app.organization o left join app.league l on l.id = o.league_id
     where o.id in (select authz.my_admin_area_org_ids())
     order by o.name, o.id`;
  const out: OrgSummary[] = [];
  for (const r of rows) {
    out.push({
      id: r.id,
      name: r.name,
      league:
        r.league_id !== null && r.league_name !== null
          ? { id: r.league_id, name: r.league_name }
          : null,
      permissions: await permissionsIn(tx, r.id),
    });
  }
  return out;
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

/**
 * Names only, never contact details (FR-024). Active members of the org in an admin role (fact F4: the Admins
 * card never lists coaches), sorted by first and last name.
 */
async function adminRows(tx: Tx, orgId: string, membershipId?: string): Promise<AdminRowDb[]> {
  const only = membershipId ? tx`and m.id = ${membershipId}::uuid` : tx``;
  return tx<AdminRowDb[]>`
    select m.id as membership_id, m.adult_id, a.first_name, a.last_name,
           (m.adult_id = authz.current_adult_id()) as is_me, m.started_at,
           exists (select 1 from app.mfa_factor f where f.adult_id = m.adult_id and f.status = 'active') as has_factor
      from app.membership m join app.adult a on a.id = m.adult_id
     where m.organization_id = ${orgId}::uuid and m.status = 'active' and app.role_is_admin(m.role) ${only}
     order by a.first_name, a.last_name, m.id`;
}

export async function myFirstName(tx: Tx): Promise<string> {
  const rows = await tx<{ first_name: string }[]>`
    select first_name from app.adult where id = authz.current_adult_id()`;
  return rows[0]?.first_name ?? "";
}

/**
 * The org page (5A). The caller has passed `requireAdminArea`. Each section comes back only with its permission
 * (usable now); without it the section is empty (`[]`, no seasons), so 002 and 004 code keeps its types and the app
 * hides the card by `permissions`. Null when the org row is not readable.
 */
export async function getOrgDetail(tx: Tx, orgId: string): Promise<OrgDetail | null> {
  const orgs = await tx<
    { id: string; name: string; league_id: string | null; league_name: string | null }[]
  >`
    select o.id, o.name, l.id as league_id, l.name as league_name
      from app.organization o left join app.league l on l.id = o.league_id
     where o.id = ${orgId}::uuid`;
  const org = orgs[0];
  if (!org) return null;
  const permissions = await permissionsIn(tx, orgId);
  const has = (p: (typeof permissions)[number]) => permissions.includes(p);
  const admins = has("staff.read") ? (await adminRows(tx, orgId)).map(toAdminRow) : [];
  const openInvites = has("staff.read")
    ? (await openInviteRows(tx, orgId, "admin")).map(toAdminInviteRow)
    : [];
  const activity = has("activity.read") ? (await listOrgActivity(tx, orgId, 5, null)).items : [];
  const used = admins.length + openInvites.length;
  return {
    id: org.id,
    name: org.name,
    league:
      org.league_id !== null && org.league_name !== null
        ? { id: org.league_id, name: org.league_name }
        : null,
    admins,
    openInvites,
    limits: { maxAdminsAndInvites: MAX_ADMINS_AND_INVITES, used },
    activity,
    can: {
      invite: has("staff.manage") && used < MAX_ADMINS_AND_INVITES,
      leave: has("staff.manage") && admins.length > 1,
    },
    seasons: has("season_setup.read")
      ? await seasonsSummary(tx, orgId)
      : { today: await orgToday(tx, orgId), items: [], archivedCount: 0 },
    permissions,
    staff:
      has("staff.read") && has("season_setup.read")
        ? await staffSummary(tx, orgId, await orgToday(tx, orgId))
        : null,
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

/**
 * The membership must belong to the org in the path and be in an admin role, else it looks like any unknown id (404):
 * a coach's membership id is not an admin page (contracts/api.md "The gate").
 */
export async function requireAdminMembershipInOrg(
  tx: Tx,
  orgId: string,
  membershipId: string,
): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.membership m
     where m.id = ${membershipId}::uuid and m.organization_id = ${orgId}::uuid and app.role_is_admin(m.role)`;
  if (rows.length === 0) throw ApiProblem.of("not_found");
}

export async function getAdminDetail(
  tx: Tx,
  orgId: string,
  membershipId: string,
): Promise<AdminDetail | null> {
  const row = (await adminRows(tx, orgId, membershipId))[0];
  if (!row) return null;
  const count = await tx<{ n: number }[]>`
    select count(*)::int as n from app.membership m
     where m.organization_id = ${orgId}::uuid and m.status = 'active' and app.role_is_admin(m.role)`;
  const activeAdmins = count[0]?.n ?? 0;
  const permissions = await permissionsIn(tx, orgId);
  const base = toAdminRow(row);
  return {
    ...base,
    can: {
      remove: permissions.includes("staff.manage") && !base.isMe,
      resetSecondStep:
        permissions.includes("admin_mfa.manage") && !base.isMe && base.secondStep === "set_up",
      leave: permissions.includes("staff.manage") && base.isMe && activeAdmins > 1,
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
    /** The client's id (a retry is a replay); null for 002's callers, which have none. */
    id: string | null;
    inviteeName: string;
    contactKind: "email" | "phone";
    contactValue: string;
    tokenHash: Buffer;
    roleKey: string | undefined;
    teamId: string | undefined;
    position: TeamPosition | undefined;
  },
): Promise<{
  invite: StaffInviteRow;
  role: { label: string; isAdmin: boolean };
  inviterFirstName: string;
  replayed: boolean;
}> {
  const rows = await tx<{ invite_id: string; replayed: boolean }[]>`
    select invite_id, replayed from app.create_admin_invite(
      ${input.orgId}::uuid, ${input.id}::uuid, ${input.inviteeName}::text,
      ${input.contactKind}::app.contact_kind, ${input.contactValue}::text, ${input.tokenHash}::bytea,
      ${input.roleKey ?? null}::text, ${input.teamId ?? null}::uuid,
      ${input.position ?? null}::app.team_position)`;
  const r = rows[0] as { invite_id: string; replayed: boolean };
  const { invite, role } = await readInvite(tx, r.invite_id);
  return { invite, role, inviterFirstName: await myFirstName(tx), replayed: r.replayed };
}

export async function reshareAdminInvite(
  tx: Tx,
  inviteId: string,
  tokenHash: Buffer,
): Promise<{
  expiresAt: string;
  inviterFirstName: string;
  role: { label: string; isAdmin: boolean };
}> {
  await tx`select app.reshare_admin_invite(${inviteId}::uuid, ${tokenHash}::bytea)`;
  const { invite, role } = await readInvite(tx, inviteId);
  return { expiresAt: invite.expiresAt, inviterFirstName: await myFirstName(tx), role };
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
  role_key: string;
  role_label: string;
  team_id: string | null;
  team_name: string | null;
  season_name: string | null;
  team_usable: boolean | null;
  position: TeamPosition | null;
  position_label: string | null;
  position_available: boolean | null;
  current_head_name: string | null;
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
    role: { key: r.role_key, label: r.role_label },
    team:
      r.team_id !== null && r.team_name !== null
        ? {
            id: r.team_id,
            name: r.team_name,
            seasonName: r.season_name ?? "",
            usable: r.team_usable === true,
          }
        : null,
    position:
      r.position !== null
        ? {
            key: r.position,
            label: r.position_label ?? r.position,
            available: r.position_available !== false,
            currentHeadName: r.current_head_name,
          }
        : null,
  };
}

/** Returns the new membership id. */
export async function confirmAdminAcceptance(
  tx: Tx,
  inviteId: string,
  position: "assistant" | undefined,
): Promise<string> {
  const rows = await tx<{ id: string }[]>`
    select app.confirm_admin_acceptance(${inviteId}::uuid, ${position ?? null}::app.team_position) as id`;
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
  role_has_positions: boolean | null;
  role_is_admin: boolean | null;
  role_scope: "org" | "team" | null;
  /** Every role's scope by key: a 007 `staff.removed` entry's `roles[]` snapshots hold only key and label. */
  role_scopes: Record<string, string> | null;
  /** 007: `admin_invite.closed_already_admin` holds no role snapshot; the invite's role, when it is not an admin role. */
  invite_role: { key: string; label: string } | null;
  /** 007: an `admin.mfa_*` entry whose acting adult never held a membership in this org (a cross-org reset). */
  actor_elsewhere: boolean;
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
  const staff = staffParts(r);
  const renamed = r.action === "org.renamed" || r.action === "league.renamed";
  return {
    id: r.id,
    at: r.occurred_at.toISOString(),
    actor:
      r.actor_kind === "operator"
        ? { kind: "operator" }
        : r.actor_elsewhere
          ? { kind: "elsewhere" }
          : r.actor_kind === "system"
            ? { kind: "system" }
            : { kind: "adult", name: r.actor_display_name ?? "", isMe: r.is_me },
    action: r.action as OrgActivityItem["action"],
    subject: r.subject_name ? { name: r.subject_name } : null,
    changes: renamed
      ? [{ field: "name", before: asText(r.before?.name), after: asText(r.after?.name) }]
      : r.action === "org.league_changed"
        ? [
            {
              field: "league",
              before: asText(r.before?.leagueName),
              after: asText(r.after?.leagueName),
            },
          ]
        : r.action === "team.updated"
          ? teamChanges(r)
          : seasonChanges(r),
    method: methodOf(r),
    ...teamAndSeason(r, staff),
    staff,
    registration: registrationParts(r),
    ...scheduleParts(r),
    ...feeParts(r),
  };
}

const isScheduleAction = (action: string) => action.startsWith("team_event.");
const EVENT_KINDS = new Set(["game", "practice"]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 011: the names and date of a `team_event.*` entry, from the payload snapshot (data-model §4). Null for an entry whose snapshot
 * lacks a valid kind or date: the page leaves that line out rather than show an invented "practice on 1970-01-01".
 */
function readSchedule(r: ActivityRow): NonNullable<OrgActivityItem["schedule"]> | null {
  const added = r.action === "team_event.added";
  const side = added ? r.after : r.before;
  const kind = asText(side?.kind) ?? asText(r.after?.kind);
  const events = Array.isArray(r.after?.events) ? (r.after.events as { date?: unknown }[]) : [];
  const date = added ? asText(events[0]?.date) : asText(r.before?.date);
  if (kind === null || !EVENT_KINDS.has(kind) || date === null || !ISO_DATE.test(date)) return null;
  const count = added && typeof r.after?.count === "number" ? r.after.count : 1;
  const cancelled = r.action === "team_event.cancelled";
  const reason = cancelled ? asText(r.after?.reason) : null;
  return {
    teamName: asText(r.after?.teamName) ?? "",
    eventKind: kind as "game" | "practice",
    eventCount: Math.max(1, count),
    eventDate: date,
    reason: reason as NonNullable<OrgActivityItem["schedule"]>["reason"],
    reasonText: cancelled ? asText(r.after?.reasonText) : null,
  };
}

function scheduleParts(r: ActivityRow): { schedule?: NonNullable<OrgActivityItem["schedule"]> } {
  const schedule = isScheduleAction(r.action) ? readSchedule(r) : null;
  return schedule === null ? {} : { schedule };
}

const isRegistrationAction = (action: string) => action.startsWith("registration");
/** 013: `fee.*` entries are for `fees.read` holders only (contracts/api.md §5). */
const isFeeAction = (action: string) => action.startsWith("fee.");

const FEE_METHODS = new Set(["cash", "cheque"]);
const asCents = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) ? v : null;

/**
 * 013 (contracts/api.md §5): the names and amounts of a fee entry, from the payload snapshot. A refund's amounts are the
 * refunded totals (`amountRefundedCents`, before and after); the mark's note is never read.
 */
function feeParts(r: ActivityRow): { fee?: NonNullable<OrgActivityItem["fee"]> } {
  if (!isFeeAction(r.action)) return {};
  const refund = r.action === "fee.card_refunded";
  const first = asText(r.after?.childFirstName);
  const last = asText(r.after?.childLastName);
  const method = asText(r.after?.method) ?? asText(r.before?.method);
  return {
    fee: {
      childName: first === null ? null : last === null ? first : `${first} ${last}`,
      amountCents: asCents(refund ? r.after?.amountRefundedCents : r.after?.amountCents),
      fromAmountCents: asCents(refund ? r.before?.amountRefundedCents : r.before?.amountCents),
      method:
        r.action.startsWith("fee.mark") && method !== null && FEE_METHODS.has(method)
          ? (method as "cash" | "cheque")
          : null,
    },
  };
}

/** 009: the names of a registration action, from the audit payload snapshot (never from tables at read time). */
function registrationParts(r: ActivityRow): OrgActivityItem["registration"] {
  if (!isRegistrationAction(r.action)) return null;
  const first = asText(r.after?.childFirstName);
  const last = asText(r.after?.childLastName);
  const date = asText(r.after?.closeDate);
  return {
    childName: first === null ? null : last === null ? first : `${first} ${last}`,
    divisionName: asText(r.after?.divisionName),
    fromDivisionName: r.action === "registration.moved" ? asText(r.before?.divisionName) : null,
    closeDate: r.action.startsWith("registration_window.") ? date : null,
    ...teamNamesOf(r.action, r.before, r.after),
  };
}

/** The team and season of the action: 004/005's for their own entries, the payload snapshots for staff entries. */
function teamAndSeason(
  r: ActivityRow,
  staff: OrgActivityItem["staff"],
): Pick<OrgActivityItem, "team" | "season" | "division" | "copied"> {
  if (staff === null) return { ...teamParts(r), ...seasonParts(r) };
  const team = r.after?.team;
  const teamName =
    team && typeof team === "object" ? asText((team as { name?: unknown }).name) : null;
  const seasonName = asText(r.after?.seasonName);
  return {
    team: teamName === null ? null : { name: teamName },
    season: seasonName === null ? null : { name: seasonName },
    division: null,
    copied: null,
  };
}

const isPositionKey = (v: unknown): v is TeamPosition => v === "head" || v === "assistant";

function labelled(v: unknown): { key: string; label: string } | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { key?: unknown; label?: unknown };
  return typeof o.key === "string" && typeof o.label === "string"
    ? { key: o.key, label: o.label }
    : null;
}

/** 007: the roles a `staff.removed` entry ended (`after.roles`, in role order); empty for 006's single `role`. */
function rolesOf(r: ActivityRow): { key: string; label: string; scope: "org" | "team" }[] {
  if (r.action !== "staff.removed" || !Array.isArray(r.after?.roles)) return [];
  return r.after.roles.flatMap((x: unknown) => {
    const l = labelled(x);
    return l === null
      ? []
      : [{ ...l, scope: r.role_scopes?.[l.key] === "org" ? ("org" as const) : ("team" as const) }];
  });
}

function positionOf(v: unknown): { key: TeamPosition; label: string } | null {
  const p = labelled(v);
  return p && isPositionKey(p.key) ? { key: p.key, label: p.label } : null;
}

/**
 * Staff entries (006, contracts/api.md "Org activity"): null for actions whose payload has no `role` (002's invite
 * entries read as the admin role). The labels are the snapshots in the payload, so history keeps a renamed or
 * retired role's words (FR-006); `hasPositions`, `isAdminRole` and `scope` are the role's own data (never its name, FR-003), snapshotted in the payload
 * at write time (history survives a role edit, FR-006) with the current definition as the fallback for older entries.
 */
function staffParts(r: ActivityRow): OrgActivityItem["staff"] {
  const roles = rolesOf(r);
  const role =
    labelled(r.after?.role) ?? labelled(r.before?.role) ?? roles[0] ?? labelled(r.invite_role);
  if (role === null) return null;
  const swap = r.after?.swappedWith;
  const swapped =
    swap && typeof swap === "object" ? (swap as { name?: unknown; position?: unknown }) : null;
  const swappedPosition = swapped ? positionOf(swapped.position) : null;
  const removed =
    (r.action === "staff.removed" || r.action === "staff.role_removed") &&
    Array.isArray(r.after?.teams)
      ? r.after.teams
      : [];
  return {
    role,
    position: positionOf(r.after?.position),
    swappedWith:
      swapped && typeof swapped.name === "string" && swappedPosition
        ? { name: swapped.name, position: swappedPosition }
        : null,
    // 007: `roleKey` says which of `roles` a team belongs to (a 007 entry's teams carry their role).
    teams: removed.flatMap((t) => {
      const o = t && typeof t === "object" ? (t as { name?: unknown; role?: unknown }) : null;
      const name = o ? asText(o.name) : null;
      if (name === null) return [];
      const roleKey = labelled(o?.role)?.key;
      return [roleKey === undefined ? { name } : { name, roleKey }];
    }),
    roles,
    noTeam: r.action === "admin_invite.confirmed" && r.after?.teamArchived === true,
    isAdminRole: r.role_is_admin === true,
    hasPositions: r.role_has_positions === true,
    scope: (r.role_scope ?? r.role_scopes?.[role.key]) === "org" ? "org" : "team",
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
  if (isRegistrationAction(r.action)) {
    const name = asText(r.after?.seasonName);
    return { season: name === null ? null : { name }, division: null, copied: null };
  }
  if (isFeeAction(r.action)) {
    const name = asText(r.after?.seasonName);
    const division = asText(r.after?.divisionName);
    return {
      season: name === null ? null : { name },
      division: division === null ? null : { name: division },
      copied: null,
    };
  }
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
    ? tx`and (e.occurred_at, e.id) < (${cursor.t}::text::timestamptz, ${cursor.id}::bigint)`
    : tx``;
  const permissions = await permissionsIn(tx, orgId);
  // 013: `fee.*` entries are for `fees.read` holders. Filtered in the query, so a page of five holds five lines the reader
  // may see (the database policy also hides them from a reader without `fees.read`).
  const mayReadFees = permissions.includes("fees.read");
  const feeFilter = mayReadFees ? tx`` : tx`and e.action not like 'fee.%'`;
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
             e.after ->> 'inviteeName') as subject_name,
           coalesce((e.after -> 'role' ->> 'hasPositions')::boolean, (e.before -> 'role' ->> 'hasPositions')::boolean,
             (select (x.head_label is not null) from app.role x
               where x.key = coalesce(e.after -> 'role' ->> 'key', e.before -> 'role' ->> 'key'))) as role_has_positions,
           coalesce((e.after -> 'role' ->> 'isAdmin')::boolean, (e.before -> 'role' ->> 'isAdmin')::boolean,
             (select app.role_is_admin(x.key) from app.role x
               where x.key = coalesce(e.after -> 'role' ->> 'key', e.before -> 'role' ->> 'key'))) as role_is_admin,
           coalesce(e.after -> 'role' ->> 'scope', e.before -> 'role' ->> 'scope',
             (select x.scope::text from app.role x
               where x.key = coalesce(e.after -> 'role' ->> 'key', e.before -> 'role' ->> 'key'))) as role_scope,
           (select jsonb_object_agg(x.key, x.scope::text) from app.role x) as role_scopes,
           (select jsonb_build_object('key', x.key, 'label', x.label)
              from app.admin_invite_v i join app.role x on x.key = i.role
             where i.id = e.invite_id and e.action = 'admin_invite.closed_already_admin'
               and not app.role_is_admin(x.key)) as invite_role,
           (e.action in ('admin.mfa_enrolled', 'admin.mfa_reset', 'admin.mfa_locked_out') and e.actor_kind = 'adult' and e.actor_adult_id is not null
            and not exists (select 1 from app.membership m
                             where m.organization_id = ${orgId}::uuid and m.adult_id = e.actor_adult_id)) as actor_elsewhere
      from audit.entry e
     where e.organization_ids @> array[${orgId}::uuid] ${after} ${feeFilter}
     order by e.occurred_at desc, e.id desc
     limit ${limit + 1}::int`;
  // Registration entries are for readers of registrations (research R12): another admin-area role sees none.
  const mayReadRegistrations = permissions.includes("registrations.read");
  // 011: `team_event.*` entries are for `schedules.read` holders (ADR 0015 amendment).
  const mayReadSchedules = permissions.includes("schedules.read");
  const page = rows
    .slice(0, limit)
    .filter(
      (r) =>
        KNOWN_ACTIONS.has(r.action) &&
        (mayReadRegistrations || !isRegistrationAction(r.action)) &&
        (!isScheduleAction(r.action) || (mayReadSchedules && readSchedule(r) !== null)),
    );
  const lastRow = rows[Math.min(limit, rows.length) - 1];
  return {
    items: page.map(toActivityItem),
    nextCursor:
      rows.length > limit && lastRow
        ? encodeCursor({ t: lastRow.at_micros, id: lastRow.id })
        : null,
  };
}
