import {
  ClubSignedPapersResponse,
  SeasonSignaturesResponse,
  SeasonWaivers,
  type SetSeasonWaiverRequest,
  SignedPapersResponse,
  WaiverFileResponse,
} from "@sm/contracts";
import type { WaiverKind } from "@sm/domain";
import { request, requestBytes } from "@/api/client";

const enc = encodeURIComponent;
const org = (orgId: string) => `/v1/admin/orgs/${enc(orgId)}`;
const season = (orgId: string, seasonId: string) => `${org(orgId)}/seasons/${enc(seasonId)}`;
const mine = (childId: string, registrationId: string) =>
  `/v1/children/${enc(childId)}/registrations/${enc(registrationId)}/waivers`;
const theirs = (orgId: string, seasonId: string, registrationId: string) =>
  `${season(orgId, seasonId)}/registrations/${enc(registrationId)}/waivers`;

/** The 049 endpoints (`apps/api/src/routes/waivers.ts`). Every PDF is read as bytes, never cached by the query client. */
export const waiverApi = {
  /** The server records the opening: a signature of this file is refused without one. */
  openForSignUp: (code: string, fileId: string) =>
    requestBytes("POST", "/v1/registration-links/waiver", { body: { code, fileId } }),
  mine: (childId: string, registrationId: string) =>
    request("GET", mine(childId, registrationId), { response: SignedPapersResponse }),
  openMine: (childId: string, registrationId: string, kind: WaiverKind) =>
    requestBytes("POST", `${mine(childId, registrationId)}/${kind}/open`),
  upload: (orgId: string, name: string, bytes: Uint8Array<ArrayBuffer>) =>
    request("POST", `${org(orgId)}/waiver-files`, {
      rawBody: bytes,
      headers: { "Content-Type": "application/pdf", "x-file-name": enc(name) },
      response: WaiverFileResponse,
    }),
  file: (orgId: string, fileId: string) =>
    requestBytes("GET", `${org(orgId)}/waiver-files/${enc(fileId)}`),
  season: (orgId: string, seasonId: string) =>
    request("GET", `${season(orgId, seasonId)}/waivers`, { response: SeasonWaivers }),
  set: (orgId: string, seasonId: string, kind: WaiverKind, body: SetSeasonWaiverRequest) =>
    request("PUT", `${season(orgId, seasonId)}/waivers/${kind}`, { body, response: SeasonWaivers }),
  remove: (orgId: string, seasonId: string, kind: WaiverKind, expectedVersion: number) =>
    request(
      "DELETE",
      `${season(orgId, seasonId)}/waivers/${kind}?expectedVersion=${expectedVersion}`,
      { response: SeasonWaivers },
    ),
  signatures: (orgId: string, seasonId: string) =>
    request("GET", `${season(orgId, seasonId)}/waivers/signatures`, {
      response: SeasonSignaturesResponse,
    }),
  registration: (orgId: string, seasonId: string, registrationId: string) =>
    request("GET", theirs(orgId, seasonId, registrationId), { response: ClubSignedPapersResponse }),
  openTheirs: (orgId: string, seasonId: string, registrationId: string, kind: WaiverKind) =>
    requestBytes("POST", `${theirs(orgId, seasonId, registrationId)}/${kind}/open`),
};
