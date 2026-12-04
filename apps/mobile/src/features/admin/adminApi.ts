import {
  AdminAcceptance,
  type AdminConfirmRequest,
  AdminDetail,
  AdminInviteAcceptResponse,
  type AdminInviteCreateRequest,
  AdminInviteCreateResponse,
  AdminInviteLookupResponse,
  AdminReshareResponse,
  LeagueActivityResponse,
  LeagueDetail,
  LeaguesResponse,
  OrgActivityResponse,
  OrgDetail,
  OrgsResponse,
} from "@sm/contracts";
import { request } from "@/api/client";

const enc = encodeURIComponent;

/**
 * The 002 admin endpoints (contracts/api.md "Admin invite, invitee side" and "Admin side"), beside 001's `api`
 * in `@/api/client`: same `request` (bearer token, one refresh on 401, `ApiError`/`NetworkError`, dev-time
 * contract check). Screens call these through TanStack Query. A 404 on an org route is handled by
 * `useAdminFailure` (the caller is no longer an admin of that org).
 */
export const adminApi = {
  lookupInvite: (token: string) =>
    request("POST", "/v1/admin-invites/lookup", {
      body: { token },
      response: AdminInviteLookupResponse,
    }),
  acceptInvite: (token: string) =>
    request("POST", "/v1/admin-invites/accept", {
      body: { token },
      response: AdminInviteAcceptResponse,
    }),
  declineInvite: (token: string) =>
    request("POST", "/v1/admin-invites/decline", { body: { token } }),

  orgs: () => request("GET", "/v1/admin/orgs", { response: OrgsResponse }),
  org: (orgId: string) => request("GET", `/v1/admin/orgs/${enc(orgId)}`, { response: OrgDetail }),
  orgActivity: (orgId: string, cursor?: string) =>
    request(
      "GET",
      `/v1/admin/orgs/${enc(orgId)}/activity${cursor ? `?cursor=${enc(cursor)}` : ""}`,
      {
        response: OrgActivityResponse,
      },
    ),

  // 008b: the league's own read endpoints (contracts/api.md). A 404 is `handleLeagueGone`.
  leagues: () => request("GET", "/v1/admin/leagues", { response: LeaguesResponse }),
  league: (leagueId: string) =>
    request("GET", `/v1/admin/leagues/${enc(leagueId)}`, { response: LeagueDetail }),
  leagueActivity: (leagueId: string, cursor?: string) =>
    request(
      "GET",
      `/v1/admin/leagues/${enc(leagueId)}/activity${cursor ? `?cursor=${enc(cursor)}` : ""}`,
      { response: LeagueActivityResponse },
    ),

  createInvite: (orgId: string, body: AdminInviteCreateRequest) =>
    request("POST", `/v1/admin/orgs/${enc(orgId)}/invites`, {
      body,
      response: AdminInviteCreateResponse,
    }),
  reshareInvite: (inviteId: string) =>
    request("POST", `/v1/admin/invites/${enc(inviteId)}/reshare`, {
      response: AdminReshareResponse,
    }),
  revokeInvite: (inviteId: string) => request("POST", `/v1/admin/invites/${enc(inviteId)}/revoke`),
  acceptance: (inviteId: string) =>
    request("GET", `/v1/admin/invites/${enc(inviteId)}/acceptance`, { response: AdminAcceptance }),
  /** `body.position: "assistant"` is the FR-014 override when the head place filled after the invite was accepted. */
  confirmInvite: (inviteId: string, body?: AdminConfirmRequest) =>
    request("POST", `/v1/admin/invites/${enc(inviteId)}/confirm`, {
      ...(body ? { body } : {}),
      response: OrgDetail,
    }),
  rejectInvite: (inviteId: string) => request("POST", `/v1/admin/invites/${enc(inviteId)}/reject`),

  adminDetail: (orgId: string, membershipId: string) =>
    request("GET", `/v1/admin/orgs/${enc(orgId)}/admins/${enc(membershipId)}`, {
      response: AdminDetail,
    }),
  removeAdmin: (orgId: string, membershipId: string) =>
    request("POST", `/v1/admin/orgs/${enc(orgId)}/admins/${enc(membershipId)}/remove`),
  resetSecondStep: (orgId: string, membershipId: string) =>
    request("POST", `/v1/admin/orgs/${enc(orgId)}/admins/${enc(membershipId)}/reset-mfa`),
  leaveOrg: (orgId: string) => request("POST", `/v1/admin/orgs/${enc(orgId)}/leave`),
};
