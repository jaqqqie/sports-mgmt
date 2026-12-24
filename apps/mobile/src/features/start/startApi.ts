import {
  type AddLeagueClubRequest,
  AdminInviteCreateResponse,
  type ClubInviteRequest,
  type StartRequest,
  StartResponse,
} from "@sm/contracts";
import { isApiError, request } from "@/api/client";

const enc = encodeURIComponent;

/**
 * The server may have made it although no answer came: a retry with the same id is then answered as done, whatever the form says
 * by then. So the form stays as it was sent until an answer comes.
 */
export const unanswered = (error: unknown): boolean =>
  error != null && !(isApiError(error) && error.status < 500);

export type Owner = "org" | "league";
const base = (kind: Owner, id: string) =>
  `/v1/admin/${kind === "org" ? "orgs" : "leagues"}/${enc(id)}`;

/** 051: starting a league or club, adding clubs, and correcting what we haven't approved yet. */
export const startApi = {
  startClub: (body: StartRequest) =>
    request("POST", "/v1/admin/orgs", { body, response: StartResponse }),
  startLeague: (body: StartRequest) =>
    request("POST", "/v1/admin/leagues", { body, response: StartResponse }),
  addClub: (leagueId: string, body: AddLeagueClubRequest) =>
    request("POST", `${base("league", leagueId)}/clubs`, { body, response: StartResponse }),
  inviteClub: (leagueId: string, orgId: string, body: ClubInviteRequest) =>
    request("POST", `${base("league", leagueId)}/clubs/${enc(orgId)}/invite`, {
      body,
      response: AdminInviteCreateResponse,
    }),
  rename: (kind: Owner, id: string, name: string) =>
    request("PATCH", base(kind, id), { body: { name } }),
  sendAgain: (kind: Owner, id: string, name: string) =>
    request("POST", `${base(kind, id)}/send-again`, { body: { name } }),
};
