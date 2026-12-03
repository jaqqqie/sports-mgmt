import {
  type RemoveFromStaffRequest,
  type RemovePersonFromStaffRequest,
  RolesResponse,
  SeasonDetail,
  type StaffAssignRequest,
  StaffMember,
  StaffPage,
  type StaffPositionRequest,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;
const org = (orgId: string) => `/v1/admin/orgs/${enc(orgId)}`;
const team = (orgId: string, seasonId: string, teamId: string) =>
  `${org(orgId)}/seasons/${enc(seasonId)}/teams/${enc(teamId)}`;

/**
 * The 006 staff endpoints (contracts/api.md "Staff routes"), beside `adminApi` and `teamsApi`. Staff writes on a team are
 * addressed under the season, like 005's team routes, and answer the whole `SeasonDetail` (`useStaffCache(orgId).changed`);
 * a `409 edit_conflict` carries `conflict` (with `current`) except on the two removals, whose caller refetches the person.
 * Invites are `adminApi.createInvite` (its body carries `roleKey`, `teamId`, `position`).
 */
export const staffApi = {
  roles: () => request("GET", "/v1/roles", { response: RolesResponse }),
  page: (orgId: string, seasonId?: string) =>
    request("GET", `${org(orgId)}/staff${seasonId ? `?seasonId=${enc(seasonId)}` : ""}`, {
      response: StaffPage,
    }),
  person: (orgId: string, adultId: string) =>
    request("GET", `${org(orgId)}/people/${enc(adultId)}`, { response: StaffMember }),
  assign: (orgId: string, seasonId: string, teamId: string, body: StaffAssignRequest) =>
    request("POST", `${team(orgId, seasonId, teamId)}/staff`, { body, response: SeasonDetail }),
  position: (
    orgId: string,
    seasonId: string,
    teamId: string,
    assignmentId: string,
    body: StaffPositionRequest,
  ) =>
    request("POST", `${team(orgId, seasonId, teamId)}/staff/${enc(assignmentId)}/position`, {
      body,
      response: SeasonDetail,
    }),
  unassign: (
    orgId: string,
    seasonId: string,
    teamId: string,
    assignmentId: string,
    expectedVersion: number,
  ) =>
    request("POST", `${team(orgId, seasonId, teamId)}/staff/${enc(assignmentId)}/remove`, {
      body: { expectedVersion },
      response: SeasonDetail,
    }),
  /** Remove as <role>: ends one membership (006's route, 007's "Remove as"). */
  removeRole: (orgId: string, membershipId: string, expectedAssignmentIds: string[]) => {
    const body: RemoveFromStaffRequest = { expectedAssignmentIds };
    return request("POST", `${org(orgId)}/memberships/${enc(membershipId)}/remove-from-staff`, {
      body,
    });
  },
  /** Remove from staff: every non-admin membership and assignment in one write (007). */
  removePersonFromStaff: (orgId: string, adultId: string, body: RemovePersonFromStaffRequest) =>
    request("POST", `${org(orgId)}/people/${enc(adultId)}/remove-from-staff`, { body }),
};
