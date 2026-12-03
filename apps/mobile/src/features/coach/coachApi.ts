import { CoachTeamDetail, MyTeamsResponse, type StepDownRequest } from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;

/**
 * The coach's own routes (contracts/api.md "Coach routes"): only teams the caller is on now. A `404` on a team means it
 * is no longer one of theirs (ended, archived, deleted); `409 edit_conflict` on step down has no `current` (refetch).
 */
export const coachApi = {
  teams: () => request("GET", "/v1/teams", { response: MyTeamsResponse }),
  team: (teamId: string) =>
    request("GET", `/v1/teams/${enc(teamId)}`, { response: CoachTeamDetail }),
  stepDown: (teamId: string, body: StepDownRequest) =>
    request("POST", `/v1/teams/${enc(teamId)}/step-down`, { body, response: MyTeamsResponse }),
};
