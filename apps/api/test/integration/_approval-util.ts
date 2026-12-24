/**
 * 051 (specs/051-start-a-league): helpers for starting a league or club in the app and our check of it. Every create is
 * the request the app sends; approve and decline are the operator's functions (`ops.*`, called as the owner).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { Actor, ApiResponse, World } from "./_harness.js";
import { tokenFromAdminInviteUrl } from "./_util.js";

export type Kind = "league" | "org";

export const tag = () =>
  Array.from(randomBytes(8), (b) => String.fromCharCode(97 + (b % 26))).join("");

/** Each rate-limited call moves the limiter's clock on. */
export function limiterClock() {
  let now = Date.now();
  return {
    limiterNow: () => {
      now += 7_000;
      return now;
    },
  };
}

export const leagueUrl = (leagueId: string) => `/v1/admin/leagues/${leagueId}`;
export const orgUrl = (orgId: string) => `/v1/admin/orgs/${orgId}`;
export const urlOf = (kind: Kind, id: string) => (kind === "league" ? leagueUrl(id) : orgUrl(id));
export const clubsUrl = (leagueId: string) => `${leagueUrl(leagueId)}/clubs`;

export const postLeague = (who: Actor, name: string, id: string = randomUUID()) =>
  who.post("/v1/admin/leagues", { id, name });
export const postClub = (who: Actor, name: string, id: string = randomUUID()) =>
  who.post("/v1/admin/orgs", { id, name });
export const postLeagueClub = (
  who: Actor,
  leagueId: string,
  name: string,
  iRunIt: boolean,
  id: string = randomUUID(),
) => who.post(clubsUrl(leagueId), { id, name, iRunIt });

function created(res: ApiResponse, id: string): string {
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  expect((res.body as { id: string }).id).toBe(id);
  return id;
}
export async function startLeague(who: Actor, name = `League ${tag()}`) {
  const id = randomUUID();
  return { id: created(await postLeague(who, name, id), id), name };
}
export async function startClub(who: Actor, name = `Club ${tag()}`) {
  const id = randomUUID();
  return { id: created(await postClub(who, name, id), id), name };
}
export async function addClub(
  who: Actor,
  leagueId: string,
  iRunIt: boolean,
  name = `Club ${tag()}`,
) {
  const id = randomUUID();
  return { id: created(await postLeagueClub(who, leagueId, name, iRunIt, id), id), name };
}

export const inviteUrlOf = (leagueId: string, orgId: string) =>
  `${clubsUrl(leagueId)}/${orgId}/invite`;
export const postClubInvite = (
  who: Actor,
  leagueId: string,
  orgId: string,
  email: string,
  id: string = randomUUID(),
  name = "Club Admin",
) => who.post(inviteUrlOf(leagueId, orgId), { id, name, email });

/** "Someone else": the league admin invites `invitee`, who accepts the ordinary admin invite. */
export async function giveClubAdmin(
  leagueAdmin: Actor,
  leagueId: string,
  orgId: string,
  invitee: Actor,
): Promise<void> {
  const res = await postClubInvite(leagueAdmin, leagueId, orgId, invitee.email);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const token = tokenFromAdminInviteUrl((res.body as { inviteUrl: string }).inviteUrl);
  const accepted = await invitee.post("/v1/admin-invites/accept", { token });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
}

/** The code `check:list` shows for a league: it stands for the waiting clubs we saw. */
export async function codeOf(w: World, leagueId: string): Promise<string | null> {
  const rows = await w.sql<{ code: string | null }>(
    "select code from ops.list_waiting() where id = $1::uuid",
    [leagueId],
  );
  return rows[0]?.code ?? null;
}
export async function approve(w: World, kind: Kind, id: string, name: string): Promise<void> {
  await w.sql("select ops.approve($1, $2::uuid, $3, $4)", [
    kind,
    id,
    name,
    kind === "league" ? await codeOf(w, id) : null,
  ]);
}
export async function decline(w: World, kind: Kind, id: string, reason: string): Promise<void> {
  await w.sql("select ops.decline($1, $2::uuid, $3)", [kind, id, reason]);
}

/** `approval` of the league or club page. */
export async function approvalOf(who: Actor, kind: Kind, id: string) {
  const res = await who.get(urlOf(kind, id));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { approval?: { state: string; reason: string | null } }).approval;
}

/** The club's approval as stored (for a club nobody in the test may read). */
export async function storedApproval(
  w: World,
  kind: Kind,
  id: string,
): Promise<string | undefined> {
  const table = kind === "league" ? "app.league" : "app.organization";
  const rows = await w.sql<{ approval: string }>(
    `select approval::text as approval from ${table} where id = $1::uuid`,
    [id],
  );
  return rows[0]?.approval;
}

export async function membersOf(who: Actor, leagueId: string) {
  const res = await who.get(leagueUrl(leagueId));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (
    res.body as {
      members: {
        id: string;
        name: string;
        admin?: { state: string; inviteeName: string | null } | null;
      }[];
    }
  ).members;
}
