/**
 * 007 (specs/007-office-staff) fixtures for the office-staff screen tests: the four role definitions of the example org
 * (Admin, Registrar, Treasurer, Coach, in the roles' order), the example people, and world builders on top of
 * `seasonsWorld`. Contract shapes come from `contracts/api.md` §1.
 *
 * The fake API does not know the 007 fields yet (T009, Mobile lane, adds them). These tests assume, and T009 must match:
 *   - `AdminWorld.staff[orgId].people[].memberships[]` may carry `secondStep?: "set_up" | "not_set_up" | null` (default null).
 *     The fake copies it into `StaffMember.memberships[].secondStep` only when the org's `permissions` include `admin_mfa.manage`
 *     (otherwise null), per contracts §1.
 *   - `GET …/people/{adultId}` answers `can.removeRole` = holds `staff.manage` and the person has at least two non-admin memberships;
 *     `can.resetSecondStep` = holds `admin_mfa.manage` and the person is not me and some membership's `secondStep` is `"set_up"`.
 *   - `POST …/people/{adultId}/remove-from-staff` (`RemovePersonFromStaffRequest`): 410 when the person has no non-admin membership;
 *     409 `edit_conflict` when `expectedMembershipIds` or `expectedAssignmentIds` differ (as sets) from the person's non-admin
 *     memberships and active assignments; otherwise 204, ends every non-admin membership and assignment (an admin membership stays,
 *     and so does the person then); the person leaves the staff list when nothing remains.
 *   - `POST …/admins/{membershipId}/reset-mfa` accepts any membership of the org whose role needs MFA and sets its `secondStep` to
 *     `"not_set_up"`; 204.
 *   - `FakeWorld.me.admin.receivesUpdates` (boolean) and `FakeWorld.me.teams.memberOrgCount` are what `GET /v1/me` answers.
 *   - `POST /v1/admin-invites/lookup` answers whatever `AdminWorld.lookups[token]` holds, including `role.description`, `role.scope`.
 */
import type { MeResponse, RoleDefinition, StaffInviteRow, StaffPerson } from "@sm/contracts";
import { AID, adminMe } from "./admin-fixtures";
import { aliceMe } from "./fixtures";
import {
  coltsSeason,
  fall26,
  fall27,
  G,
  ORG1,
  SID,
  season,
  seasonsWorld,
  TID,
  team,
} from "./seasons-support";
import { role, staffPerson, teamStaffEntry } from "./staff-support";

export const AD = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
export const ASSIGN = (n: number) =>
  `a5000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
export const MEMBERSHIP = (n: number) =>
  `ab000000-0000-4000-8000-0000000000${n.toString(16).padStart(2, "0")}`;

/** data-model §2, verbatim. */
export const REGISTRAR_DESCRIPTION =
  "Sees seasons, divisions and teams. Registrations and eligibility documents come later. Needs the Face ID step.";
export const TREASURER_DESCRIPTION =
  "Sees seasons, divisions and teams. Payments and reports come later. Needs the Face ID step.";

const ALL_PERMS = [
  "season_setup.read",
  "season_setup.manage",
  "staff.read",
  "staff.manage",
  "activity.read",
  "admin_mfa.manage",
] as const;

export const ADMIN = role({
  key: "org_admin",
  label: "Admin",
  pluralLabel: "Admins",
  description: "Everything: seasons, teams, people and settings. Needs the Face ID step.",
  needsMfa: true,
  scope: "org",
  invitable: true,
  isAdmin: true,
  positions: null,
  sortOrder: 10,
  retired: false,
  permissions: [...ALL_PERMS],
});
export const REGISTRAR = role({
  key: "registrar",
  label: "Registrar",
  pluralLabel: "Registrars",
  description: REGISTRAR_DESCRIPTION,
  needsMfa: true,
  scope: "org",
  invitable: true,
  isAdmin: false,
  positions: null,
  sortOrder: 12,
  retired: false,
  permissions: ["season_setup.read"],
});
export const TREASURER = role({
  key: "treasurer",
  label: "Treasurer",
  pluralLabel: "Treasurers",
  description: TREASURER_DESCRIPTION,
  needsMfa: true,
  scope: "org",
  invitable: true,
  isAdmin: false,
  positions: null,
  sortOrder: 14,
  retired: false,
  permissions: ["season_setup.read"],
});
export const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  description:
    "Sees only the teams they coach, each player's name, grade and age, and the team's schedule. Head coaches also set practices. Play counts come later.",
  needsMfa: false,
  scope: "team",
  invitable: true,
  isAdmin: false,
  positions: { head: "Head coach", assistant: "Assistant" },
  sortOrder: 20,
  retired: false,
  permissions: ["own_teams.read"],
});
/** `GET /v1/roles`: in the roles' order. */
export const OFFICE_ROLES: RoleDefinition[] = [ADMIN, REGISTRAR, TREASURER, COACH];

/** A `StaffPerson` membership with the 007 field the fake reads (see the header). */
export type OfficeMembership = {
  membershipId: string;
  roleKey: string;
  secondStep?: "set_up" | "not_set_up" | null;
};

// Example people (spec "User Scenarios"): Priya Natarajan is registrar and assistant on K–2nd Navy; Tom Becker is treasurer.
export const PRIYA = AD(21);
export const TOM = AD(22);
export const RITA = AD(23);
export const MARCUS = AD(24);
export const LUIS = AD(25);
export const M_PRIYA_REG = MEMBERSHIP(0xe1);
export const M_PRIYA_COACH = MEMBERSHIP(0xe2);
export const M_TOM = MEMBERSHIP(0xe3);
export const M_RITA_ADMIN = MEMBERSHIP(0xe4);
export const M_RITA_REG = MEMBERSHIP(0xe5);
export const M_MARCUS_ADMIN = MEMBERSHIP(0xe6);
export const M_MARCUS_REG = MEMBERSHIP(0xe7);
export const M_MARCUS_COACH = MEMBERSHIP(0xe8);
export const M_LUIS = MEMBERSHIP(0xe9);
export const A_PRIYA = ASSIGN(21);
export const A_MARCUS = ASSIGN(24);
export const A_LUIS = ASSIGN(25);

const assignment = (
  assignmentId: string,
  teamId: string,
  teamName: string,
  divisionId: string,
  position: "head" | "assistant",
) => ({ assignmentId, teamId, teamName, divisionId, roleKey: "coach", position, version: 1 });

const withMemberships = (p: StaffPerson, memberships: OfficeMembership[]): StaffPerson =>
  ({ ...p, memberships }) as StaffPerson;

export const priya = (over: Partial<StaffPerson> = {}): StaffPerson =>
  withMemberships(
    staffPerson({
      adultId: PRIYA,
      firstName: "Priya",
      lastName: "Natarajan",
      assignments: [assignment(A_PRIYA, TID(7), "K–2nd Navy", G.k2, "assistant")],
      ...over,
    }),
    [
      { membershipId: M_PRIYA_REG, roleKey: "registrar", secondStep: "not_set_up" },
      { membershipId: M_PRIYA_COACH, roleKey: "coach", secondStep: null },
    ],
  );
export const tom = (over: Partial<StaffPerson> = {}): StaffPerson =>
  withMemberships(
    staffPerson({ adultId: TOM, firstName: "Tom", lastName: "Becker", assignments: [], ...over }),
    [{ membershipId: M_TOM, roleKey: "treasurer", secondStep: "set_up" }],
  );
export const rita = (): StaffPerson =>
  withMemberships(
    staffPerson({ adultId: RITA, firstName: "Rita", lastName: "Soto", assignments: [] }),
    [
      { membershipId: M_RITA_ADMIN, roleKey: "org_admin", secondStep: "set_up" },
      { membershipId: M_RITA_REG, roleKey: "registrar", secondStep: "set_up" },
    ],
  );
export const marcus = (): StaffPerson =>
  withMemberships(
    staffPerson({
      adultId: MARCUS,
      firstName: "Marcus",
      lastName: "Reyes",
      assignments: [assignment(A_MARCUS, TID(6), "6th Navy", G.g6, "head")],
    }),
    [
      { membershipId: M_MARCUS_ADMIN, roleKey: "org_admin", secondStep: "set_up" },
      { membershipId: M_MARCUS_REG, roleKey: "registrar", secondStep: "set_up" },
      { membershipId: M_MARCUS_COACH, roleKey: "coach", secondStep: null },
    ],
  );
export const luis = (): StaffPerson =>
  withMemberships(
    staffPerson({
      adultId: LUIS,
      firstName: "Luis",
      lastName: "Ortega",
      assignments: [assignment(A_LUIS, TID(1), "3rd–4th Navy", G.g34, "head")],
    }),
    [{ membershipId: M_LUIS, roleKey: "coach", secondStep: null }],
  );

export const JORDAN_INVITE: StaffInviteRow = {
  inviteId: "ad000000-0000-4000-8000-0000000000b1",
  inviteeName: "Jordan Ellis",
  status: "pending",
  expiresAt: "2027-08-17T10:00:00.000Z",
  inviterName: "Dana Whitfield",
  roleKey: "registrar",
  team: null,
  position: null,
};

const member = (
  assignmentId: string,
  adultId: string,
  firstName: string,
  lastName: string,
  position: "head" | "assistant",
) =>
  teamStaffEntry({
    kind: "member",
    assignmentId,
    adultId,
    firstName,
    lastName,
    roleKey: "coach",
    position,
    version: 1,
    updatedAt: "2027-08-01T15:04:05.000Z",
    updatedBy: null,
    isMe: false,
  });

/** Fall 2027 with Priya on K–2nd Navy, Luis on 3rd–4th Navy and Marcus on 6th Navy. */
export const officeSeason = () =>
  fall27({
    k2: [
      team({
        id: TID(7),
        name: "K–2nd Navy",
        divisionId: G.k2,
        staff: [member(A_PRIYA, PRIYA, "Priya", "Natarajan", "assistant")],
      }),
      team({ id: TID(8), name: "K–2nd Gold", divisionId: G.k2, staff: [] }),
    ],
    g34: [
      team({
        id: TID(1),
        name: "3rd–4th Navy",
        divisionId: G.g34,
        staff: [member(A_LUIS, LUIS, "Luis", "Ortega", "head")],
      }),
    ],
    g5: [team({ id: TID(4), name: "5th Navy", divisionId: G.g5, staff: [] })],
    g6: [
      team({
        id: TID(6),
        name: "6th Navy",
        divisionId: G.g6,
        staff: [member(A_MARCUS, MARCUS, "Marcus", "Reyes", "head")],
      }),
    ],
  });

export interface OfficeWorldOptions {
  /** The org's permissions as `OrgDetail.permissions` (what the caller holds here). Default: every admin permission. */
  permissions?: readonly string[];
  people?: StaffPerson[];
  invites?: StaffInviteRow[];
  roles?: RoleDefinition[];
  me?: MeResponse;
}

/** An admin's world: the Chargers with the office staff, the four roles, and Alice (the admin) as `me`. */
export function officeWorld(o: OfficeWorldOptions = {}) {
  const w = seasonsWorld({
    // Fall 2028: upcoming and empty, so the Staff page has a second live season to switch to (US3-4).
    org1: [
      officeSeason(),
      fall26(),
      season({
        id: SID.fall28,
        name: "Fall 2028",
        startDate: "2028-08-01",
        endDate: "2028-11-14",
        ageAsOf: "2028-09-01",
      }),
    ],
    org2: [coltsSeason()],
    chargersOver: { permissions: [...(o.permissions ?? ALL_PERMS)] as never },
  });
  return {
    ...w,
    me: o.me ?? withReceivesUpdates(adminMe(2), true),
    roles: o.roles ?? OFFICE_ROLES,
    admin: {
      ...(w.admin as NonNullable<typeof w.admin>),
      staff: {
        [ORG1]: {
          people: o.people ?? [marcus(), priya(), rita(), tom(), luis()],
          invites: o.invites ?? [JORDAN_INVITE],
        },
      },
    },
  };
}

/** `GET /v1/me` with the 007 flag set (the field is typed from T006 on; cast so this compiles before then). */
export function withReceivesUpdates(me: MeResponse, receivesUpdates: boolean): MeResponse {
  return { ...me, admin: { ...me.admin, receivesUpdates } } as MeResponse;
}

/** A registrar or treasurer's `me`: the Admin tab, no admin updates, one org of staff notices, no Teams tab. */
export const officeMe = (memberOrgCount = 1): MeResponse =>
  ({
    ...aliceMe,
    admin: { orgCount: 1, leagueCount: 0, receivesUpdates: false },
    teams: { count: 0, memberOrgCount },
  }) as MeResponse;

export { AID, G, ORG1, SID, TID };
