import type {
  PermissionKey,
  RoleDefinition,
  StaffAssignment,
  StaffMember,
  StaffPage,
  StaffPerson,
  StaffSeason,
  StaffSummary,
  TeamPosition,
  TeamStaffEntry,
} from "@sm/contracts";
import { pickStaffSeason, STAFF_LIMITS, seasonStatus } from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { openInviteRows } from "./invite-rows.js";

/**
 * Staff (006, contracts/api.md). Reads are plain SELECTs under RLS; writes go through the `app.*` commands, which
 * repeat the gate and decide every rule under the org lock. No function here compares a role key to a literal
 * (research R13): the role's own data decides what it can do.
 */

// ---------------------------------------------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------------------------------------------

interface RoleRow {
  role_key: string;
  label: string;
  plural_label: string;
  description: string;
  needs_mfa: boolean;
  scope: "org" | "team";
  invitable: boolean;
  is_admin: boolean;
  head_label: string | null;
  assistant_label: string | null;
  sort_order: number;
  retired: boolean;
  permissions: PermissionKey[];
}

/** `GET /v1/roles`: every role, retired included, by sort order then key. */
export async function listRoles(tx: Tx): Promise<RoleDefinition[]> {
  const rows = await tx<RoleRow[]>`
    select r.key as role_key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope::text as scope,
           r.invitable, app.role_is_admin(r.key) as is_admin, r.head_label, r.assistant_label,
           r.sort_order::int as sort_order, (r.retired_at is not null) as retired,
           array(select rp.permission_key::text from app.role_permission rp
                  where rp.role_key = r.key order by rp.permission_key) as permissions
      from app.role r
    where r.scope in ('org', 'team')
     order by r.sort_order, r.key`;
  return rows.map((r) => ({
    key: r.role_key,
    label: r.label,
    pluralLabel: r.plural_label,
    description: r.description,
    needsMfa: r.needs_mfa,
    scope: r.scope,
    invitable: r.invitable,
    isAdmin: r.is_admin,
    positions:
      r.head_label !== null && r.assistant_label !== null
        ? { head: r.head_label, assistant: r.assistant_label }
        : null,
    sortOrder: r.sort_order,
    retired: r.retired,
    permissions: r.permissions,
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// Staff on the teams of a season (Team.staff)
// ---------------------------------------------------------------------------------------------------------------

interface MemberRow {
  assignment_id: string;
  team_id: string;
  adult_id: string;
  first_name: string;
  last_name: string;
  role_key: string;
  role_order: number;
  position: TeamPosition | null;
  version: number;
  updated_at: Date;
  updated_by_name: string | null;
  updated_by_me: boolean;
  is_me: boolean;
}

interface TeamInviteRow {
  invite_id: string;
  team_id: string;
  invitee_name: string;
  role_key: string;
  role_order: number;
  position: TeamPosition | null;
  status: "pending" | "awaiting_confirmation";
  expires_at: Date;
}

/**
 * Per team of the season, per role (sort order): the head, then the other members by first and last name, then the
 * open invites in created order (FR-016). Call it only for a caller who holds `staff.read`.
 */
export async function teamStaff(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<Map<string, TeamStaffEntry[]>> {
  const members = await tx<MemberRow[]>`
    select a.id as assignment_id, a.team_id, a.adult_id, ad.first_name, ad.last_name, a.role_key,
           r.sort_order::int as role_order, a.position::text as position, a.version, a.updated_at,
           coalesce((select u.first_name || ' ' || u.last_name from app.adult u where u.id = a.updated_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.team_id = a.team_id and e.actor_adult_id = a.updated_by_adult_id
                      order by e.id desc limit 1)) as updated_by_name,
           (a.updated_by_adult_id = authz.current_adult_id()) as updated_by_me,
           (a.adult_id = authz.current_adult_id()) as is_me
      from app.team_assignment a
      join app.team t on t.id = a.team_id
      join app.adult ad on ad.id = a.adult_id
      join app.role r on r.key = a.role_key
     where t.season_id = ${seasonId}::uuid and a.organization_id = ${orgId}::uuid and a.status = 'active'`;
  const invites = await tx<TeamInviteRow[]>`
    select i.id as invite_id, i.team_id, i.invitee_name, i.role as role_key, r.sort_order::int as role_order,
           i.position::text as position, i.effective_status as status,
           case when i.effective_status = 'awaiting_confirmation' then i.acceptance_expires_at else i.expires_at end as expires_at
      from app.admin_invite_v i
      join app.team t on t.id = i.team_id
      join app.role r on r.key = i.role
     where t.season_id = ${seasonId}::uuid and i.organization_id = ${orgId}::uuid
       and i.effective_status in ('pending', 'awaiting_confirmation')
     order by i.created_at, i.id`;

  const byTeam = new Map<string, { m: MemberRow[]; i: TeamInviteRow[] }>();
  const slot = (teamId: string) => {
    let s = byTeam.get(teamId);
    if (!s) {
      s = { m: [], i: [] };
      byTeam.set(teamId, s);
    }
    return s;
  };
  for (const m of members) slot(m.team_id).m.push(m);
  for (const i of invites) slot(i.team_id).i.push(i);

  const name = (m: MemberRow) => `${m.first_name} ${m.last_name}`.toLowerCase();
  const out = new Map<string, TeamStaffEntry[]>();
  for (const [teamId, { m, i }] of byTeam) {
    const roles = [...new Set([...m.map((x) => x.role_key), ...i.map((x) => x.role_key)])];
    const order = (k: string) =>
      (m.find((x) => x.role_key === k) ?? i.find((x) => x.role_key === k))?.role_order ?? 0;
    roles.sort((a, b) => order(a) - order(b) || (a < b ? -1 : a > b ? 1 : 0));
    const entries: TeamStaffEntry[] = [];
    for (const role of roles) {
      const mine = m
        .filter((x) => x.role_key === role)
        .sort(
          (a, b) =>
            Number(b.position === "head") - Number(a.position === "head") ||
            (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0) ||
            (a.assignment_id < b.assignment_id ? -1 : 1),
        );
      for (const x of mine) {
        entries.push({
          kind: "member",
          assignmentId: x.assignment_id,
          adultId: x.adult_id,
          firstName: x.first_name,
          lastName: x.last_name,
          roleKey: x.role_key,
          position: x.position,
          version: x.version,
          updatedAt: x.updated_at.toISOString(),
          updatedBy:
            x.updated_by_name === null ? null : { name: x.updated_by_name, isMe: x.updated_by_me },
          isMe: x.is_me,
        });
      }
      for (const x of i.filter((y) => y.role_key === role)) {
        entries.push({
          kind: "invite",
          inviteId: x.invite_id,
          inviteeName: x.invitee_name,
          roleKey: x.role_key,
          position: x.position,
          status: x.status,
          expiresAt: x.expires_at.toISOString(),
        });
      }
    }
    out.set(teamId, entries);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The org page row
// ---------------------------------------------------------------------------------------------------------------

/**
 * `OrgDetail.staff` (SI-6, SI-17): the season FR-015 picks, the first non-retired team-scoped role by sort order,
 * the people in that role (memberships plus open invites, every season) and the teams without cover.
 */
export async function staffSummary(tx: Tx, orgId: string, today: string): Promise<StaffSummary> {
  const season = pickStaffSeason(await nonArchivedSeasons(tx, orgId, today), today);
  const roles = await tx<{ role_key: string }[]>`
    select r.key as role_key from app.role r
     where r.scope = 'team' and r.retired_at is null order by r.sort_order, r.key limit 1`;
  const roleKey = roles[0]?.role_key ?? null;
  if (roleKey === null) {
    return {
      seasonId: season?.id ?? null,
      seasonName: season?.name ?? null,
      roleKey,
      count: 0,
      teamsWithout: 0,
      teamCount: 0,
    };
  }
  const counts = await tx<{ n: number; teams: number; without: number }[]>`
    select (select count(*) from app.membership m
             where m.organization_id = ${orgId}::uuid and m.status = 'active' and m.role = ${roleKey}::text)::int
         + (select count(*) from app.admin_invite_v i
             where i.organization_id = ${orgId}::uuid and i.role = ${roleKey}::text
               and i.effective_status in ('pending', 'awaiting_confirmation'))::int as n,
           (select count(*) from app.team t
             where t.season_id = ${season?.id ?? null}::uuid and t.archived_at is null)::int as teams,
           (select count(*) from app.team t
             where t.season_id = ${season?.id ?? null}::uuid and t.archived_at is null
               and not exists (select 1 from app.team_assignment a
                                where a.team_id = t.id and a.role_key = ${roleKey}::text and a.status = 'active')
               and not exists (select 1 from app.admin_invite_v i
                                where i.team_id = t.id and i.role = ${roleKey}::text
                                  and i.effective_status in ('pending', 'awaiting_confirmation')))::int as without`;
  const c = counts[0];
  return {
    seasonId: season?.id ?? null,
    seasonName: season?.name ?? null,
    roleKey,
    count: c?.n ?? 0,
    teamsWithout: c?.without ?? 0,
    teamCount: c?.teams ?? 0,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The Staff page and the person page
// ---------------------------------------------------------------------------------------------------------------

async function nonArchivedSeasons(tx: Tx, orgId: string, today: string): Promise<StaffSeason[]> {
  const rows = await tx<{ id: string; name: string; start_date: string; end_date: string }[]>`
    select s.id, s.name, s.start_date::text, s.end_date::text from app.season s
     where s.organization_id = ${orgId}::uuid and s.archived_at is null
     order by s.start_date desc, s.id`;
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    status: seasonStatus(s.start_date, s.end_date, today),
    startDate: s.start_date,
    endDate: s.end_date,
  }));
}

interface AssignmentRow {
  assignment_id: string;
  team_id: string;
  team_name: string;
  division_id: string;
  season_id: string;
  adult_id: string;
  role_key: string;
  position: TeamPosition | null;
  version: number;
}

const toAssignment = (r: AssignmentRow): StaffAssignment => ({
  assignmentId: r.assignment_id,
  teamId: r.team_id,
  teamName: r.team_name,
  divisionId: r.division_id,
  roleKey: r.role_key,
  position: r.position,
  version: r.version,
});

/** Active assignments on the non-archived teams of the given seasons, by role order, head first, team name. */
async function assignmentRows(
  tx: Tx,
  orgId: string,
  seasonIds: string[],
  adultId: string | null,
): Promise<AssignmentRow[]> {
  if (seasonIds.length === 0) return [];
  const only = adultId ? tx`and a.adult_id = ${adultId}::uuid` : tx``;
  return tx<AssignmentRow[]>`
    select a.id as assignment_id, a.team_id, t.name as team_name, t.division_id, t.season_id, a.adult_id,
           a.role_key, a.position::text as position, a.version
      from app.team_assignment a
      join app.team t on t.id = a.team_id
      join app.role r on r.key = a.role_key
     where a.organization_id = ${orgId}::uuid and a.status = 'active' and t.archived_at is null
       and t.season_id = any(${seasonIds}::uuid[]) ${only}
     order by r.sort_order, r.key, (a.position is null), a.position, lower(t.name), a.id`;
}

interface PersonMembershipRow {
  membership_id: string;
  adult_id: string;
  first_name: string;
  last_name: string;
  is_me: boolean;
  role_key: string;
  started_at: Date;
  is_admin: boolean;
  needs_mfa: boolean;
  /** Only read when the caller holds `admin_mfa.manage` here (`mfa_factor` RLS); else null. */
  has_factor: boolean | null;
}

async function membershipRows(
  tx: Tx,
  orgId: string,
  adultId: string | null,
): Promise<PersonMembershipRow[]> {
  const only = adultId ? tx`and m.adult_id = ${adultId}::uuid` : tx``;
  // 007 (data-model §4): the second-step status is read in the caller's transaction, so `mfa_factor` RLS applies
  // on top of this check; no definer function. Only the person page asks for it.
  const canManageMfa = adultId
    ? tx`authz.has_permission(${orgId}::uuid, 'admin_mfa.manage'::app.permission_key)`
    : tx`false`;
  return tx<PersonMembershipRow[]>`
    select m.id as membership_id, m.adult_id, a.first_name, a.last_name,
           (m.adult_id = authz.current_adult_id()) as is_me, m.role as role_key, m.started_at,
           app.role_is_admin(m.role) as is_admin, r.needs_mfa,
           case when ${canManageMfa}
                then exists (select 1 from app.mfa_factor f where f.adult_id = m.adult_id and f.status = 'active')
           end as has_factor
      from app.membership m
      join app.adult a on a.id = m.adult_id
      join app.role r on r.key = m.role
     where m.organization_id = ${orgId}::uuid and m.status = 'active' ${only}
     order by a.first_name, a.last_name, m.adult_id, r.sort_order, r.key`;
}

/** `GET …/staff`. `today` is the org's today. An unknown or archived `seasonId` is `410 gone`. */
export async function staffPage(
  tx: Tx,
  orgId: string,
  today: string,
  requestedSeasonId: string | undefined,
): Promise<StaffPage> {
  const seasons = await nonArchivedSeasons(tx, orgId, today);
  let seasonId: string | null;
  if (requestedSeasonId !== undefined) {
    if (!seasons.some((s) => s.id === requestedSeasonId)) throw ApiProblem.of("gone");
    seasonId = requestedSeasonId;
  } else {
    seasonId = pickStaffSeason(seasons, today)?.id ?? null;
  }
  const memberships = await membershipRows(tx, orgId, null);
  const assignments = await assignmentRows(tx, orgId, seasonId ? [seasonId] : [], null);
  const people: StaffPerson[] = [];
  const byAdult = new Map<string, StaffPerson>();
  for (const m of memberships) {
    let p = byAdult.get(m.adult_id);
    if (!p) {
      p = {
        adultId: m.adult_id,
        firstName: m.first_name,
        lastName: m.last_name,
        isMe: m.is_me,
        memberships: [],
        assignments: [],
      };
      byAdult.set(m.adult_id, p);
      people.push(p);
    }
    p.memberships.push({ membershipId: m.membership_id, roleKey: m.role_key });
  }
  for (const a of assignments) byAdult.get(a.adult_id)?.assignments.push(toAssignment(a));

  const invites = await openInviteRows(tx, orgId, "staff");
  const used = memberships.filter((m) => !m.is_admin).length + invites.length;
  const manage = await tx<{ usable: boolean }[]>`
    select authz.has_permission(${orgId}::uuid, 'staff.manage'::app.permission_key) as usable`;
  return {
    seasons,
    seasonId,
    people,
    invites,
    limits: {
      maxStaffAndInvites: STAFF_LIMITS.maxStaffAndInvites,
      used,
      maxPerTeam: STAFF_LIMITS.maxPerTeam,
    },
    can: { invite: manage[0]?.usable === true && used < STAFF_LIMITS.maxStaffAndInvites },
  };
}

/** `GET …/people/{adultId}`. Null when the adult has no active membership in the org (`410 gone`). */
export async function staffMember(
  tx: Tx,
  orgId: string,
  adultId: string,
  today: string,
): Promise<StaffMember | null> {
  const memberships = await membershipRows(tx, orgId, adultId);
  const first = memberships[0];
  if (!first) return null;
  const seasons = await nonArchivedSeasons(tx, orgId, today);
  const assignments = await assignmentRows(
    tx,
    orgId,
    seasons.map((s) => s.id),
    adultId,
  );
  const manage = await tx<{ usable: boolean }[]>`
    select authz.has_permission(${orgId}::uuid, 'staff.manage'::app.permission_key) as usable`;
  const canManage = manage[0]?.usable === true;
  const nonAdmin = memberships.filter((m) => !m.is_admin).length;
  const seasonsOut = seasons
    .map((season) => ({
      season,
      assignments: assignments.filter((a) => a.season_id === season.id).map(toAssignment),
    }))
    .filter((s) => s.assignments.length > 0);
  return {
    adultId: first.adult_id,
    firstName: first.first_name,
    lastName: first.last_name,
    isMe: first.is_me,
    memberships: memberships.map((m) => ({
      membershipId: m.membership_id,
      roleKey: m.role_key,
      since: m.started_at.toISOString(),
      secondStep:
        !m.needs_mfa || m.has_factor === null ? null : m.has_factor ? "set_up" : "not_set_up",
    })),
    seasons: seasonsOut,
    can: {
      removeFromStaff: canManage && nonAdmin >= 1,
      // 007: each role card offers Remove as <role> only while there is another role to keep.
      removeRole: canManage && nonAdmin >= 2,
      resetSecondStep:
        !first.is_me && memberships.some((m) => m.needs_mfa && m.has_factor === true),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Existence checks and commands
// ---------------------------------------------------------------------------------------------------------------

/** The assignment must belong to that team of that org, else it looks like any unknown id (`410 gone`). */
export async function requireAssignmentOnTeam(
  tx: Tx,
  orgId: string,
  teamId: string,
  assignmentId: string,
): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.team_assignment
     where id = ${assignmentId}::uuid and team_id = ${teamId}::uuid and organization_id = ${orgId}::uuid`;
  if (rows.length === 0) throw ApiProblem.of("gone");
}

/** `replayed` is true when the id already existed in this org: nothing was written. */
export async function assignStaff(
  tx: Tx,
  orgId: string,
  teamId: string,
  input: { id: string; adultId: string; roleKey: string; position: TeamPosition | null },
): Promise<{ replayed: boolean }> {
  const rows = await tx<{ replayed: boolean }[]>`
    select replayed from app.assign_staff(
      ${orgId}::uuid, ${input.id}::uuid, ${teamId}::uuid, ${input.adultId}::uuid, ${input.roleKey}::text,
      ${input.position}::app.team_position)`;
  return { replayed: rows[0]?.replayed === true };
}

export async function setStaffPosition(
  tx: Tx,
  orgId: string,
  assignmentId: string,
  input: {
    expectedVersion: number;
    position: TeamPosition;
    expectedHeadAssignmentId: string | null;
  },
): Promise<void> {
  await tx`select app.set_staff_position(
    ${orgId}::uuid, ${assignmentId}::uuid, ${input.expectedVersion}::int, ${input.position}::app.team_position,
    ${input.expectedHeadAssignmentId}::uuid)`;
}

export async function unassignStaff(
  tx: Tx,
  orgId: string,
  assignmentId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.unassign_staff(${orgId}::uuid, ${assignmentId}::uuid, ${expectedVersion}::int)`;
}

export async function removeFromStaff(
  tx: Tx,
  orgId: string,
  membershipId: string,
  expectedAssignmentIds: string[],
): Promise<void> {
  await tx`select app.remove_staff(${orgId}::uuid, ${membershipId}::uuid, ${expectedAssignmentIds}::uuid[])`;
}

/**
 * 007: ends every non-admin membership and assignment of one person in one entry. SM022 (the sets differ from what
 * the admin saw) and SM023 (none left) come back as database errors; the route maps them.
 */
export async function removePersonFromStaff(
  tx: Tx,
  orgId: string,
  adultId: string,
  expected: { expectedMembershipIds: string[]; expectedAssignmentIds: string[] },
): Promise<void> {
  await tx`select app.remove_person_from_staff(
    ${orgId}::uuid, ${adultId}::uuid, ${expected.expectedMembershipIds}::uuid[], ${expected.expectedAssignmentIds}::uuid[])`;
}

/**
 * Who last changed this person's roles or teams in the org, and when (ADR 0014): the newest staff-change entry
 * about them there (`staff.*`, or `admin_invite.confirmed`), never MFA or invite-lifecycle entries.
 * Read in a second transaction after SM022 aborted the first. Null when no entry names them.
 */
export async function lastChangeToPerson(
  tx: Tx,
  orgId: string,
  adultId: string,
): Promise<{ changedBy: { name: string; isMe: boolean } | null; changedAt: string } | null> {
  const rows = await tx<{ occurred_at: Date; name: string | null; is_me: boolean }[]>`
    select e.occurred_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = e.actor_adult_id),
                    e.actor_display_name) as name,
           (e.actor_adult_id = authz.current_adult_id()) as is_me
      from audit.entry e
     where e.organization_ids @> array[${orgId}::uuid] and e.subject_adult_id = ${adultId}::uuid
       and e.actor_kind = 'adult'
       and (e.action like 'staff.%' or e.action = 'admin_invite.confirmed')
     order by e.id desc limit 1`;
  const r = rows[0];
  if (!r) return null;
  return {
    changedBy: r.name === null ? null : { name: r.name, isMe: r.is_me },
    changedAt: r.occurred_at.toISOString(),
  };
}

/** The person a membership belongs to, for the conflict lookup; null when unknown here. */
export async function membershipAdult(
  tx: Tx,
  orgId: string,
  membershipId: string,
): Promise<string | null> {
  const rows = await tx<{ adult_id: string }[]>`
    select adult_id from app.membership where id = ${membershipId}::uuid and organization_id = ${orgId}::uuid`;
  return rows[0]?.adult_id ?? null;
}
