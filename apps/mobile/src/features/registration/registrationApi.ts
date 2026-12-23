import {
  ChildDetails,
  ChildRegistrationsResponse,
  type HideAddressRequest,
  type OpenRegistrationRequest,
  type PlaceRegistrationRequest,
  PrivateDetails,
  type RegisterRequest,
  RegisterResponse,
  type RegistrationCloseDateRequest,
  RegistrationDetail,
  RegistrationLinkPage,
  type SaveChildDetailsRequest,
  SeasonDetail,
  SeasonQuestions,
  SeasonRegistrationsResponse,
  type SetSeasonQuestionsRequest,
  StartPaymentResponse,
  type WindowVersionRequest,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;
const season = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${enc(orgId)}/seasons/${enc(seasonId)}`;
const one = (orgId: string, seasonId: string, registrationId: string) =>
  `${season(orgId, seasonId)}/registrations/${enc(registrationId)}`;

/**
 * The 009 registration endpoints (contracts/api.md "Endpoints"), beside `seasonsApi`. Guardian side: the link lookup, register,
 * a child's registrations and withdraw. Admin side: the window (open, close, close date; each answers the whole `SeasonDetail`),
 * the list, one registration, place or move, remove (`204`). A 404 on an admin call means the permission is gone.
 */
export const registrationApi = {
  lookup: (code: string) =>
    request("POST", "/v1/registration-links/lookup", {
      body: { code },
      response: RegistrationLinkPage,
    }),
  register: (body: RegisterRequest) =>
    request("POST", "/v1/registrations", { body, response: RegisterResponse }),
  childRegistrations: (childId: string) =>
    request("GET", `/v1/children/${enc(childId)}/registrations`, {
      response: ChildRegistrationsResponse,
    }),
  withdraw: (childId: string, registrationId: string) =>
    request("POST", `/v1/children/${enc(childId)}/registrations/${enc(registrationId)}/withdraw`),
  /**
   * 013: starts (or replays, with the same `attemptId`) the card payment of a registration's fee. The body carries no amount: the server
   * decides it. The answer holds what the Stripe SDK needs (`StartPaymentResponse`); 201 for a new attempt, 200 for a replay.
   */
  startPayment: (childId: string, registrationId: string, attemptId: string) =>
    request("POST", `/v1/children/${enc(childId)}/registrations/${enc(registrationId)}/payments`, {
      body: { attemptId },
      response: StartPaymentResponse,
    }),
  // 047 (ADR 0029)
  childDetails: (childId: string) =>
    request("GET", `/v1/children/${enc(childId)}/details`, { response: ChildDetails }),
  saveChildDetails: (childId: string, body: SaveChildDetailsRequest) =>
    request("PUT", `/v1/children/${enc(childId)}/details`, { body, response: ChildDetails }),
  questions: (orgId: string, seasonId: string) =>
    request("GET", `${season(orgId, seasonId)}/questions`, { response: SeasonQuestions }),
  setQuestions: (orgId: string, seasonId: string, body: SetSeasonQuestionsRequest) =>
    request("PUT", `${season(orgId, seasonId)}/questions`, { body, response: SeasonQuestions }),
  /** Each call is recorded. The answer is for the screen's own state only: never a query or mutation cache. */
  openPrivate: (orgId: string, seasonId: string, registrationId: string) =>
    request("POST", `${one(orgId, seasonId, registrationId)}/private-details`, {
      response: PrivateDetails,
    }),
  hideAddress: (
    orgId: string,
    seasonId: string,
    registrationId: string,
    guardianId: string,
    body: HideAddressRequest,
  ) =>
    request(
      "PUT",
      `${one(orgId, seasonId, registrationId)}/guardians/${enc(guardianId)}/address-restriction`,
      { body, response: RegistrationDetail },
    ),
  showAddress: (orgId: string, seasonId: string, registrationId: string, guardianId: string) =>
    request(
      "DELETE",
      `${one(orgId, seasonId, registrationId)}/guardians/${enc(guardianId)}/address-restriction`,
      { response: RegistrationDetail },
    ),
  open: (orgId: string, seasonId: string, body: OpenRegistrationRequest) =>
    request("POST", `${season(orgId, seasonId)}/registration/open`, {
      body,
      response: SeasonDetail,
    }),
  close: (orgId: string, seasonId: string, body: WindowVersionRequest) =>
    request("POST", `${season(orgId, seasonId)}/registration/close`, {
      body,
      response: SeasonDetail,
    }),
  closeDate: (orgId: string, seasonId: string, body: RegistrationCloseDateRequest) =>
    request("POST", `${season(orgId, seasonId)}/registration/close-date`, {
      body,
      response: SeasonDetail,
    }),
  list: (orgId: string, seasonId: string) =>
    request("GET", `${season(orgId, seasonId)}/registrations`, {
      response: SeasonRegistrationsResponse,
    }),
  get: (orgId: string, seasonId: string, registrationId: string) =>
    request("GET", one(orgId, seasonId, registrationId), { response: RegistrationDetail }),
  place: (
    orgId: string,
    seasonId: string,
    registrationId: string,
    body: PlaceRegistrationRequest,
  ) =>
    request("POST", `${one(orgId, seasonId, registrationId)}/division`, {
      body,
      response: RegistrationDetail,
    }),
  remove: (orgId: string, seasonId: string, registrationId: string, expectedVersion: number) =>
    request("POST", `${one(orgId, seasonId, registrationId)}/remove`, {
      body: { expectedVersion },
    }),
};
