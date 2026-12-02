import { SeasonDetail, type TeamCreateRequest, type TeamUpdateRequest } from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;
const season = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${enc(orgId)}/seasons/${enc(seasonId)}`;
const team = (orgId: string, seasonId: string, teamId: string) =>
  `${season(orgId, seasonId)}/teams/${enc(teamId)}`;

/**
 * The 005 team endpoints (contracts/api.md "Teams"), beside `seasonsApi`. Teams are addressed under the season
 * (a move changes the division); only `add` names the division. Every answer is the whole `SeasonDetail`
 * (`useSeasonCache(orgId).changed`); `409 edit_conflict` carries `conflict`; `409 division_not_empty` is on
 * `seasonsApi.removeDivision` and carries `ApiError.teamCount`.
 */
export const teamsApi = {
  add: (orgId: string, seasonId: string, divisionId: string, body: TeamCreateRequest) =>
    request("POST", `${season(orgId, seasonId)}/divisions/${enc(divisionId)}/teams`, {
      body,
      response: SeasonDetail,
    }),
  update: (orgId: string, seasonId: string, teamId: string, body: TeamUpdateRequest) =>
    request("PATCH", team(orgId, seasonId, teamId), { body, response: SeasonDetail }),
  archive: (orgId: string, seasonId: string, teamId: string, expectedVersion: number) =>
    request("POST", `${team(orgId, seasonId, teamId)}/archive`, {
      body: { expectedVersion },
      response: SeasonDetail,
    }),
  restore: (orgId: string, seasonId: string, teamId: string, expectedVersion: number) =>
    request("POST", `${team(orgId, seasonId, teamId)}/restore`, {
      body: { expectedVersion },
      response: SeasonDetail,
    }),
  delete: (orgId: string, seasonId: string, teamId: string, expectedVersion: number) =>
    request("POST", `${team(orgId, seasonId, teamId)}/delete`, {
      body: { expectedVersion },
      response: SeasonDetail,
    }),
};
