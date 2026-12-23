import {
  type JoinWaitlistRequest,
  JoinWaitlistResponse,
  type OfferPlacesRequest,
  SeasonDetail,
  SeasonWaitlist,
  type SetWaitlistSettingRequest,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;
const season = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${enc(orgId)}/seasons/${enc(seasonId)}`;
const entry = (orgId: string, seasonId: string, entryId: string) =>
  `${season(orgId, seasonId)}/waitlist/${enc(entryId)}`;

/** The 050 endpoints (specs/050 "Interfaces"): the family's join and leave, then the club's line and its season switches. */
export const waitlistApi = {
  join: (body: JoinWaitlistRequest) =>
    request("POST", "/v1/registration-links/waitlist", { body, response: JoinWaitlistResponse }),
  leave: (childId: string, entryId: string) =>
    request("DELETE", `/v1/children/${enc(childId)}/waitlist/${enc(entryId)}`),
  line: (orgId: string, seasonId: string) =>
    request("GET", `${season(orgId, seasonId)}/waitlist`, { response: SeasonWaitlist }),
  offer: (orgId: string, seasonId: string, body: OfferPlacesRequest) =>
    request("POST", `${season(orgId, seasonId)}/waitlist/offers`, {
      body,
      response: SeasonWaitlist,
    }),
  takeBack: (orgId: string, seasonId: string, entryId: string, expectedVersion: number) =>
    request("POST", `${entry(orgId, seasonId, entryId)}/take-back`, {
      body: { expectedVersion },
      response: SeasonWaitlist,
    }),
  remove: (orgId: string, seasonId: string, entryId: string, expectedVersion: number) =>
    request("DELETE", `${entry(orgId, seasonId, entryId)}?expectedVersion=${expectedVersion}`, {
      response: SeasonWaitlist,
    }),
  setSetting: (orgId: string, seasonId: string, body: SetWaitlistSettingRequest) =>
    request("PUT", `${season(orgId, seasonId)}/waitlist-setting`, {
      body,
      response: SeasonDetail,
    }),
};
