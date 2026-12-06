/**
 * Builders for the 006 screens' tests, typed by `@sm/contracts`. Each takes `Partial` overrides of the contract type and
 * returns the contract type. The fake's world shapes they feed: `FakeWorld.roles` (`GET /v1/roles`), `AdminWorld.staff`
 * (`GET …/staff`, `GET …/people/{id}`), `FakeWorld.coach` (`GET /v1/teams`, `GET /v1/teams/{id}`); see `fake-api/staff.ts`
 * and `fake-api/coach.ts`.
 */
import type {
  CoachTeamDetail,
  MyTeamRow,
  MyTeamsResponse,
  RoleDefinition,
  StaffPerson,
  TeamStaffEntry,
} from "@sm/contracts";

let n = 0;
const next = (): number => {
  n += 1;
  return n;
};
/** A well-formed v4-shaped id; `prefix` is two hex digits. */
const uuid = (prefix: string): string =>
  `${prefix}000000-0000-4000-8000-${String(next()).padStart(12, "0")}`;

/** A role definition. Defaults: `pluralLabel` = `${label}s`, no description, no second step, team scope, invitable, not admin, no positions, sortOrder 10, not retired, no permissions. */
export function role(
  over: Partial<RoleDefinition> & Pick<RoleDefinition, "key" | "label">,
): RoleDefinition {
  return {
    pluralLabel: `${over.label}s`,
    description: "",
    needsMfa: false,
    scope: "team",
    invitable: true,
    isAdmin: false,
    positions: null,
    sortOrder: 10,
    retired: false,
    permissions: [],
    ...over,
  };
}

/** A person on the Staff page: not me, no memberships, no assignments. */
export function staffPerson(over: Partial<StaffPerson> = {}): StaffPerson {
  return {
    adultId: `00000000-0000-4000-8000-${String(next() + 500).padStart(12, "0")}`,
    firstName: "Pat",
    lastName: "Example",
    isMe: false,
    memberships: [],
    assignments: [],
    ...over,
  };
}

type Member = Extract<TeamStaffEntry, { kind: "member" }>;
type Invite = Extract<TeamStaffEntry, { kind: "invite" }>;

/** A staff entry on a team. `kind: "invite"` makes a pending invite; the default is an active member (version 1, not me, `updatedBy` null). */
export function teamStaffEntry(over: Partial<Invite> & { kind: "invite" }): Invite;
export function teamStaffEntry(over?: Partial<Member>): Member;
export function teamStaffEntry(
  over: Partial<Member> | (Partial<Invite> & { kind: "invite" }) = {},
) {
  if (over.kind === "invite") {
    const { kind, ...rest } = over;
    const invite: Invite = {
      kind,
      inviteId: uuid("ad"),
      inviteeName: "Invitee",
      roleKey: "role",
      position: null,
      status: "pending",
      expiresAt: "2027-08-17T10:00:00.000Z",
      ...rest,
    };
    return invite;
  }
  const member: Member = {
    assignmentId: uuid("a5"),
    adultId: `00000000-0000-4000-8000-${String(next() + 700).padStart(12, "0")}`,
    firstName: "Pat",
    lastName: "Example",
    roleKey: "role",
    position: null,
    version: 1,
    updatedAt: "2027-08-01T15:04:05.000Z",
    updatedBy: null,
    isMe: false,
    ...over,
    kind: "member",
  };
  return member;
}

/** `GET /v1/teams`: no orgs unless given. */
export function myTeams(over: Partial<MyTeamsResponse> = {}): MyTeamsResponse {
  return { orgs: [], ...over };
}

/** One team row on the Teams root. */
export function myTeamRow(
  over: Partial<MyTeamRow> & Pick<MyTeamRow, "teamId" | "teamName">,
): MyTeamRow {
  return {
    role: { key: "role", label: "Role" },
    position: null,
    others: [],
    ...over,
  };
}

/** A coach team page; override `team` and `me` to match a row of `myTeams()`. */
export function coachTeamDetail(over: Partial<CoachTeamDetail> = {}): CoachTeamDetail {
  return {
    org: { id: "0a000000-0000-4000-8000-000000000001", name: "Boerne Youth Chargers" },
    leagueName: "HCYFL",
    team: { id: "e1000000-0000-4000-8000-000000000001", name: "3rd–4th Navy" },
    division: { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: null },
    season: {
      id: "5e000000-0000-4000-8000-000000000001",
      name: "Fall 2027",
      status: "current",
      startDate: "2027-08-01",
      endDate: "2027-11-12",
      ageAsOf: "2027-09-01",
    },
    staff: [],
    admins: [],
    me: { assignmentId: "a5000000-0000-4000-8000-000000000001", version: 1 },
    roster: null,
    ...over,
  };
}
