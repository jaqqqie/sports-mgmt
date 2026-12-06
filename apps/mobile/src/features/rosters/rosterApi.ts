import {
  type AddPlayersRequest,
  AddPlayersResponse,
  DivisionRoster,
  type SetTeamRequest,
  SetTeamResponse,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;
const season = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${enc(orgId)}/seasons/${enc(seasonId)}`;

/**
 * The 010 roster endpoints (contracts/api.md "Admin"). A 404 means the caller no longer holds `registrations.read`
 * (or `rosters.manage` on a write); a 409 `edit_conflict` carries `{changedBy, changedAt}` and no `current`: the screen refetches.
 */
export const rosterApi = {
  division: (orgId: string, seasonId: string, divisionId: string) =>
    request("GET", `${season(orgId, seasonId)}/divisions/${enc(divisionId)}/roster`, {
      response: DivisionRoster,
    }),
  addPlayers: (orgId: string, seasonId: string, teamId: string, body: AddPlayersRequest) =>
    request("POST", `${season(orgId, seasonId)}/teams/${enc(teamId)}/players`, {
      body,
      response: AddPlayersResponse,
    }),
  setTeam: (orgId: string, seasonId: string, registrationId: string, body: SetTeamRequest) =>
    request("POST", `${season(orgId, seasonId)}/registrations/${enc(registrationId)}/team`, {
      body,
      response: SetTeamResponse,
    }),
};
