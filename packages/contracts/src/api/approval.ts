import { z } from "zod";
import { Name, Uuid } from "./common.js";

/** 051: start a league or club, and our check of it (specs/051-start-a-league). */

/** `with_league`: the club waits with its league. `reason`: only for those who can send it again. */
export const Approval = z.object({
  state: z.enum(["approved", "waiting", "declined", "with_league"]),
  reason: z.string().nullable(),
});
export type Approval = z.infer<typeof Approval>;

/** `POST /admin/leagues` and `POST /admin/orgs`: the id is the phone's, so a retry creates one. */
export const StartRequest = z.object({ id: Uuid, name: Name });
export type StartRequest = z.infer<typeof StartRequest>;
export const AddLeagueClubRequest = StartRequest.extend({ iRunIt: z.boolean() });
export type AddLeagueClubRequest = z.infer<typeof AddLeagueClubRequest>;
export const StartResponse = z.object({ id: Uuid });
export type StartResponse = z.infer<typeof StartResponse>;

export const LeagueClubParams = z.object({ leagueId: Uuid, orgId: Uuid });
/** Answers as `AdminInviteCreateResponse`. */
export const ClubInviteRequest = z.object({ id: Uuid, name: Name, email: z.email() });
export type ClubInviteRequest = z.infer<typeof ClubInviteRequest>;

/** `PATCH` of a league or club, and `POST …/send-again`. */
export const NameRequest = z.object({ name: Name });
export type NameRequest = z.infer<typeof NameRequest>;
