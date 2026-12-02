import {
  ArchivedSeasonsResponse,
  CopySourcesResponse,
  type DivisionCreateRequest,
  type DivisionUpdateRequest,
  type SeasonCreateRequest,
  SeasonDetail,
  type SeasonUpdateRequest,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;
const base = (orgId: string) => `/v1/admin/orgs/${enc(orgId)}/seasons`;
const season = (orgId: string, seasonId: string) => `${base(orgId)}/${enc(seasonId)}`;

/**
 * The 004 season and division endpoints (contracts/api.md "Seasons"), beside `adminApi`. Same `request`
 * (bearer token, `ApiError` with `conflict` on 409 `edit_conflict`, `NetworkError`, dev-time contract check).
 * Every season answer is the whole `SeasonDetail`; delete is `204`. A 404 means "no longer an admin of the org"
 * (`useAdminFailure`), a 410 "this season/division was deleted or removed" (`handleSeasonGone`).
 */
export const seasonsApi = {
  archived: (orgId: string) =>
    request("GET", `${base(orgId)}/archived`, { response: ArchivedSeasonsResponse }),
  copySources: (orgId: string) =>
    request("GET", `${base(orgId)}/copy-sources`, { response: CopySourcesResponse }),
  create: (orgId: string, body: SeasonCreateRequest) =>
    request("POST", base(orgId), { body, response: SeasonDetail }),
  season: (orgId: string, seasonId: string) =>
    request("GET", season(orgId, seasonId), { response: SeasonDetail }),
  update: (orgId: string, seasonId: string, body: SeasonUpdateRequest) =>
    request("PATCH", season(orgId, seasonId), { body, response: SeasonDetail }),
  archive: (orgId: string, seasonId: string, expectedVersion: number) =>
    request("POST", `${season(orgId, seasonId)}/archive`, {
      body: { expectedVersion },
      response: SeasonDetail,
    }),
  restore: (orgId: string, seasonId: string, expectedVersion: number) =>
    request("POST", `${season(orgId, seasonId)}/restore`, {
      body: { expectedVersion },
      response: SeasonDetail,
    }),
  delete: (orgId: string, seasonId: string, expectedVersion: number) =>
    request("POST", `${season(orgId, seasonId)}/delete`, { body: { expectedVersion } }),
  addDivision: (orgId: string, seasonId: string, body: DivisionCreateRequest) =>
    request("POST", `${season(orgId, seasonId)}/divisions`, { body, response: SeasonDetail }),
  updateDivision: (
    orgId: string,
    seasonId: string,
    divisionId: string,
    body: DivisionUpdateRequest,
  ) =>
    request("PATCH", `${season(orgId, seasonId)}/divisions/${enc(divisionId)}`, {
      body,
      response: SeasonDetail,
    }),
  removeDivision: (orgId: string, seasonId: string, divisionId: string, expectedVersion: number) =>
    request("POST", `${season(orgId, seasonId)}/divisions/${enc(divisionId)}/remove`, {
      body: { expectedVersion },
      response: SeasonDetail,
    }),
};
