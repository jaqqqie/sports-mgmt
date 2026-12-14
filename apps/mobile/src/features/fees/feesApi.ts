import {
  ConnectStripeResponse,
  type MarkPaidRequest,
  RegistrationPayment,
  SeasonFees,
  SeasonPayments,
  type SetFeeRequest,
  StripeSyncResponse,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;
const org = (orgId: string) => `/v1/admin/orgs/${enc(orgId)}`;
const season = (orgId: string, seasonId: string) => `${org(orgId)}/seasons/${enc(seasonId)}`;
const payment = (orgId: string, seasonId: string, registrationId: string) =>
  `${season(orgId, seasonId)}/payments/${enc(registrationId)}`;

/**
 * The 013 admin endpoints (contracts/api.md §1.2). A 404 means the fees permission is gone, a 403 `mfa_required` the gate,
 * a 410 the season is gone. Money is integer cents.
 */
export const feesApi = {
  fees: (orgId: string, seasonId: string) =>
    request("GET", `${season(orgId, seasonId)}/fees`, { response: SeasonFees }),
  setFee: (orgId: string, seasonId: string, body: SetFeeRequest) =>
    request("POST", `${season(orgId, seasonId)}/fees/amount`, { body, response: SeasonFees }),
  payments: (orgId: string, seasonId: string) =>
    request("GET", `${season(orgId, seasonId)}/payments`, { response: SeasonPayments }),
  payment: (orgId: string, seasonId: string, registrationId: string) =>
    request("GET", payment(orgId, seasonId, registrationId), { response: RegistrationPayment }),
  mark: (orgId: string, seasonId: string, registrationId: string, body: MarkPaidRequest) =>
    request("POST", `${payment(orgId, seasonId, registrationId)}/mark`, {
      body,
      response: RegistrationPayment,
    }),
  undoMark: (orgId: string, seasonId: string, registrationId: string) =>
    request("POST", `${payment(orgId, seasonId, registrationId)}/undo-mark`, {
      body: {},
      response: RegistrationPayment,
    }),
  connect: (orgId: string, seasonId: string) =>
    request("POST", `${org(orgId)}/stripe/connect`, {
      body: { seasonId },
      response: ConnectStripeResponse,
    }),
  sync: (orgId: string) =>
    request("POST", `${org(orgId)}/stripe/sync`, { body: {}, response: StripeSyncResponse }),
};
