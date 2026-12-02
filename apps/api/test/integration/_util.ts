/** Small shared helpers for the integration tests. Pure functions, no I/O. */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  AdminInviteAcceptResponse,
  AdminInviteCreateResponse,
  ApiErrorSchema,
  type DivisionCreateRequest,
  MfaChallengeResponse,
  MfaEnrollResponse,
  type MfaKind,
  MfaVerifyResponse,
  NoticesResponse,
  OrgActivityResponse,
  OrgDetail,
  type SeasonCreateRequest,
  SeasonDetail,
  type SeasonUpdateRequest,
  type TeamCreateRequest,
} from "@sm/contracts";
import { SoftAuthenticator, totpCode } from "@sm/test-authenticator";
import { expect } from "vitest";
import type { z } from "zod";
import type { Actor, ApiResponse, World } from "./_harness.js";
import { readStackEnv } from "./setup.js";

/** Asserts the HTTP status and validates the JSON body against a contract schema; returns the parsed value. */
export function parsed<S extends z.ZodType>(
  res: ApiResponse,
  status: number,
  schema: S,
): z.infer<S> {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const out = schema.safeParse(res.body);
  expect(out.success, out.success ? "" : JSON.stringify(out.error.issues)).toBe(true);
  return (out as { data: z.infer<S> }).data;
}

/** Asserts an error response: status, public code (validated against the contract error schema). */
export function expectError(res: ApiResponse, status: number, code: string): void {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const out = ApiErrorSchema.safeParse(res.body);
  expect(out.success, JSON.stringify(res.body)).toBe(true);
  expect((res.body as { error: { code: string } }).error.code).toBe(code);
}

/** The raw token from an invite URL `https://host/i#t=<token>`. */
export function tokenFromInviteUrl(url: string): string {
  const m = /#t=([A-Za-z0-9_-]+)$/.exec(url);
  expect(m, "inviteUrl must end with #t=<token>").not.toBeNull();
  return (m as RegExpExecArray)[1] as string;
}

export const sha256Hex = (s: string): string =>
  createHash("sha256").update(s, "utf8").digest("hex");

export function isoDate(daysFromToday: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

/** UTC date `years` years ago plus `plusDays` (used for the 19-year boundary). */
export function yearsAgo(years: number, plusDays = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() + plusDays);
  return d.toISOString().slice(0, 10);
}

// ===================================================================================================================
// 002: admin personas, MFA through the public API with the software authenticator, and fixture helpers.
// Personas are built the way production builds them: the operator functions (`ops.*`, called as the owner, who is a
// member of `sm_operator` locally) create league, org and the first-admin invite; everything else goes through HTTP.
// ===================================================================================================================

export { SoftAuthenticator, totpCode };
export const RP_ID = "links.example.invalid";
export const RP_ORIGIN = "https://links.example.invalid";
export const ADMIN_WORDING = "push.admin_notices.v1";
export const GUARDIAN_WORDING = "push.guardian_notices.v1";
const DAY_MS = 86_400_000;

export { DAY_MS };

const letters = (n: number) =>
  Array.from(randomBytes(n), (b) => String.fromCharCode(97 + (b % 26))).join("");

export const newAuthenticator = (): SoftAuthenticator =>
  new SoftAuthenticator({ rpId: RP_ID, origin: RP_ORIGIN });
/** 43 base64url characters, like the CLI's and the API's invite tokens. */
export const newInviteToken = (): string => randomBytes(32).toString("base64url");
export const tokenHashHex = (token: string): string =>
  createHash("sha256").update(token, "utf8").digest("hex");
/** The raw token from an admin invite URL `<base>/a#t=<token>` (same fragment form as 001). */
export function tokenFromAdminInviteUrl(url: string): string {
  const m = /\/a#t=([A-Za-z0-9_-]{43})$/.exec(url);
  expect(m, "admin inviteUrl must end with /a#t=<43 chars>").not.toBeNull();
  return (m as RegExpExecArray)[1] as string;
}

export interface Org {
  leagueId: string;
  leagueName: string;
  orgId: string;
  orgName: string;
}

/** `ops.create_league` + `ops.create_org` (letters-only names so tests can search for them in push text). */
export async function createOrg(
  w: World,
  opts: { leagueId?: string; leagueName?: string; orgName?: string } = {},
): Promise<Org> {
  const leagueName = opts.leagueName ?? `League${letters(6)}`;
  const orgName = opts.orgName ?? `Org${letters(6)}`;
  const leagueId =
    opts.leagueId ??
    (
      (await w.sql<{ id: string }>("select ops.create_league($1) as id", [leagueName]))[0] as {
        id: string;
      }
    ).id;
  const orgId = (
    (
      await w.sql<{ id: string }>("select ops.create_org($1::uuid, $2) as id", [leagueId, orgName])
    )[0] as { id: string }
  ).id;
  return { leagueId, leagueName, orgId, orgName };
}

/** `ops.create_admin_invite` as the operator. Returns the invite id and the raw token (only its hash is stored). */
export async function operatorInvite(
  w: World,
  orgId: string,
  invitee: { email: string; name?: string },
): Promise<{ inviteId: string; token: string }> {
  const token = newInviteToken();
  const rows = await w.sql<{ id: string }>(
    "select ops.create_admin_invite($1::uuid, $2, 'email'::app.contact_kind, $3, decode($4, 'hex')) as id",
    [orgId, invitee.name ?? "First Admin", invitee.email, tokenHashHex(token)],
  );
  return { inviteId: (rows[0] as { id: string }).id, token };
}

/** The org's first admin: operator invite, then accepted by `actor` through the API (state `admin`). No MFA yet. */
export async function makeFirstAdmin(w: World, actor: Actor, orgId: string): Promise<string> {
  const inv = await operatorInvite(w, orgId, { email: actor.email });
  const res = await actor.post("/v1/admin-invites/accept", { token: inv.token });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(AdminInviteAcceptResponse.parse(res.body).state).toBe("admin");
  return inv.inviteId;
}

export interface MfaSetup {
  kind: MfaKind;
  factorId: string;
  /** The soft authenticator holding the passkey (passkey kind). */
  authenticator: SoftAuthenticator;
  /** Base32 TOTP secret (totp kind). */
  totpSecret?: string | undefined;
  /** The aal2 session gotrue handed back at enrolment. */
  session: { accessToken: string; refreshToken: string; expiresAt: number };
}

/** POST /v1/mfa/enroll then /verify as `actor`, on `actor`'s session. Returns what a phone would keep. */
export async function enrollMfa(
  actor: Actor,
  kind: MfaKind = "passkey",
  authenticator: SoftAuthenticator = newAuthenticator(),
): Promise<MfaSetup> {
  const enrolled = parsed(await actor.post("/v1/mfa/enroll", { kind }), 200, MfaEnrollResponse);
  let verifyBody: Record<string, unknown>;
  let totpSecret: string | undefined;
  if (enrolled.kind === "passkey") {
    const credential = await authenticator.create(
      enrolled.creationOptions as Parameters<SoftAuthenticator["create"]>[0],
    );
    verifyBody = {
      factorId: enrolled.factorId,
      challengeId: enrolled.challengeId,
      passkey: { type: "create", credential },
    };
  } else {
    totpSecret = enrolled.totp.secret;
    verifyBody = {
      factorId: enrolled.factorId,
      challengeId: enrolled.challengeId,
      code: totpCode(enrolled.totp.secret),
    };
  }
  const verified = parsed(await actor.post("/v1/mfa/verify", verifyBody), 200, MfaVerifyResponse);
  return {
    kind,
    factorId: enrolled.factorId,
    authenticator,
    totpSecret,
    session: verified.session,
  };
}

/** The MFA check on `actor`'s session: challenge, answer with the factor, verify. Returns the verify response. */
export async function passMfaCheck(
  actor: Actor,
  factor: Pick<MfaSetup, "kind" | "authenticator" | "totpSecret">,
  opts: { atMs?: number } = {},
): Promise<ApiResponse> {
  const ch = parsed(await actor.post("/v1/mfa/challenge"), 200, MfaChallengeResponse);
  if (ch.kind === "passkey") {
    const credential = await factor.authenticator.get(
      ch.requestOptions as Parameters<SoftAuthenticator["get"]>[0],
    );
    return actor.post("/v1/mfa/verify", {
      factorId: ch.factorId,
      challengeId: ch.challengeId,
      passkey: { type: "request", credential },
    });
  }
  return actor.post("/v1/mfa/verify", {
    factorId: ch.factorId,
    challengeId: ch.challengeId,
    code: totpCode(factor.totpSecret as string, opts.atMs),
  });
}

/** Like `passMfaCheck` but asserts success. */
export async function mustPassMfaCheck(
  actor: Actor,
  factor: Pick<MfaSetup, "kind" | "authenticator" | "totpSecret">,
): Promise<void> {
  const res = await passMfaCheck(actor, factor);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** A challenge for the actor's active factor answered wrongly (a foreign passkey, or code 000000): one counted failure. */
export async function wrongMfaAnswer(actor: Actor): Promise<ApiResponse> {
  const ch = parsed(await actor.post("/v1/mfa/challenge"), 200, MfaChallengeResponse);
  if (ch.kind === "passkey") {
    // A well-formed assertion from a different key over the right challenge: gotrue must refuse it.
    const impostor = newAuthenticator();
    await impostor.create({ challenge: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" });
    const credential = await impostor.get({
      challenge: ch.requestOptions.challenge,
    });
    return actor.post("/v1/mfa/verify", {
      factorId: ch.factorId,
      challengeId: ch.challengeId,
      passkey: { type: "request", credential },
    });
  }
  return actor.post("/v1/mfa/verify", {
    factorId: ch.factorId,
    challengeId: ch.challengeId,
    code: "000000",
  });
}

/** Operator-made first admin of `orgId` who then sets up MFA (passkey by default). */
export async function setUpFirstAdmin(
  w: World,
  actor: Actor,
  orgId: string,
  kind: MfaKind = "passkey",
): Promise<MfaSetup> {
  await makeFirstAdmin(w, actor, orgId);
  return enrollMfa(actor, kind);
}

/** `inviter` (MFA-checked admin) invites `invitee` as co-admin. Returns ids, the raw token and the response. */
export async function inviteCoAdmin(
  inviter: Actor,
  orgId: string,
  invitee: { email: string },
  inviteeName = "Co Admin",
): Promise<{ inviteId: string; token: string; url: string; message: string }> {
  const out = parsed(
    await inviter.post(`/v1/admin/orgs/${orgId}/invites`, {
      inviteeName,
      contact: { kind: "email", value: invitee.email },
    }),
    201,
    AdminInviteCreateResponse,
  );
  return {
    inviteId: out.invite.inviteId,
    token: tokenFromAdminInviteUrl(out.inviteUrl),
    url: out.inviteUrl,
    message: out.shareMessage,
  };
}

/** Invite, accept (as `invitee`), confirm (as `inviter`). `invitee` becomes an active admin without MFA. */
export async function addCoAdmin(
  inviter: Actor,
  orgId: string,
  invitee: Actor,
): Promise<{ inviteId: string; membershipId: string }> {
  const inv = await inviteCoAdmin(inviter, orgId, invitee);
  const acc = await invitee.post("/v1/admin-invites/accept", { token: inv.token });
  expect(acc.status, JSON.stringify(acc.body)).toBe(200);
  expect(AdminInviteAcceptResponse.parse(acc.body).state).toBe("awaiting_confirmation");
  const conf = parsed(
    await inviter.post(`/v1/admin/invites/${inv.inviteId}/confirm`),
    200,
    OrgDetail,
  );
  const row = conf.admins.find((a) => a.adultId === invitee.userId);
  expect(row, "the confirmed admin is on the list").toBeDefined();
  return { inviteId: inv.inviteId, membershipId: (row as { membershipId: string }).membershipId };
}

/** Co-admin who also sets up MFA (passkey by default); `inviter` must be MFA-checked. */
export async function addCoAdminWithMfa(
  inviter: Actor,
  orgId: string,
  invitee: Actor,
  kind: MfaKind = "passkey",
): Promise<{ inviteId: string; membershipId: string; mfa: MfaSetup }> {
  const added = await addCoAdmin(inviter, orgId, invitee);
  return { ...added, mfa: await enrollMfa(invitee, kind) };
}

export async function orgDetail(actor: Actor, orgId: string) {
  return parsed(await actor.get(`/v1/admin/orgs/${orgId}`), 200, OrgDetail);
}

/** The membership id of `who` in the org, read as `reader` (an MFA-checked admin of it). */
export async function membershipIdOf(reader: Actor, orgId: string, who: Actor): Promise<string> {
  const d = await orgDetail(reader, orgId);
  const row = d.admins.find((a) => a.adultId === who.userId);
  expect(row, "admin is on the list").toBeDefined();
  return (row as { membershipId: string }).membershipId;
}

/**
 * Moves the actor's MFA check back in time as the owner (research S1/S3: the 7-day clauses read
 * `app.mfa_check.passed_at` and `auth.mfa_amr_claims.updated_at`, and the amr row must not predate the gotrue
 * factor, so the factor's `created_at` moves back by 60 days too). `age` is a Postgres interval string.
 */
export async function ageMfaCheck(w: World, actor: Actor, age: string): Promise<void> {
  await w.sql(
    "update auth.mfa_factors set created_at = created_at - interval '60 days' where user_id = $1",
    [actor.userId],
  );
  await w.sql("update app.mfa_check set passed_at = now() - $2::interval where session_id = $1", [
    actor.sessionId,
    age,
  ]);
  await w.sql(
    "update auth.mfa_amr_claims set updated_at = now() - $2::interval where session_id = $1 and authentication_method in ('mfa/webauthn', 'totp')",
    [actor.sessionId, age],
  );
}

export async function gotrueFactorCount(w: World, userId: string): Promise<number> {
  return (
    (
      await w.sql<{ n: number }>(
        "select count(*)::int as n from auth.mfa_factors where user_id = $1",
        [userId],
      )
    )[0] as { n: number }
  ).n;
}

/** Audit entries that organization `orgId`'s admins may read (data-model §3.10), optionally of one action. */
export async function orgAuditCount(w: World, orgId: string, action?: string): Promise<number> {
  const rows = await w.sql<{ n: number }>(
    `select count(*)::int as n from audit.entry where organization_ids @> array[$1::uuid]${
      action === undefined ? "" : " and action = $2"
    }`,
    action === undefined ? [orgId] : [orgId, action],
  );
  return (rows[0] as { n: number }).n;
}

/** The actor's notices as `kind:audience` strings, newest first. */
export async function noticeKinds(actor: Actor): Promise<string[]> {
  const items = parsed(
    await actor.get("/v1/notices", { query: { limit: 50 } }),
    200,
    NoticesResponse,
  ).items;
  return items.map((i) => `${i.kind}:${i.audience}`);
}

/** Registers this phone for push and records a "yes" for admin notices (the app's pre-prompt "Allow"). */
export async function registerAdminPhone(actor: Actor): Promise<void> {
  const put = await actor.put(`/v1/push-registrations/${actor.installationId}`, {
    expoPushToken: actor.pushToken,
    platform: "ios",
  });
  expect(put.status, JSON.stringify(put.body)).toBe(204);
  const consent = await actor.post("/v1/consent", {
    installationId: actor.installationId,
    channel: "push",
    purpose: "admin_notices",
    granted: true,
    consentWordingVersion: ADMIN_WORDING,
  });
  expect(consent.status, JSON.stringify(consent.body)).toBe(204);
}

/** Registers this phone with the 001 guardian consent. */
export async function registerGuardianPhone(actor: Actor): Promise<void> {
  const put = await actor.put(`/v1/push-registrations/${actor.installationId}`, {
    expoPushToken: actor.pushToken,
    platform: "ios",
    consentWordingVersion: GUARDIAN_WORDING,
  });
  expect(put.status, JSON.stringify(put.body)).toBe(204);
}

/** TOTP codes are valid for the current 30 s step and one either side: avoid computing one at a step edge. */
export async function awaitMidStep(): Promise<void> {
  const into = Date.now() % 30_000;
  if (into < 2_000 || into > 27_000) {
    await new Promise((r) => setTimeout(r, (into > 27_000 ? 30_000 - into : 0) + 2_100));
  }
}

/** The live refresh token of one session, read as the owner (a test-only peek: a phone keeps it in secure storage). */
export async function refreshTokenOf(w: World, sessionId: string): Promise<string> {
  const rows = await w.sql<{ token: string }>(
    "select token from auth.refresh_tokens where session_id = $1 and not revoked order by id desc limit 1",
    [sessionId],
  );
  expect(rows, "the session has a live refresh token").toHaveLength(1);
  return (rows[0] as { token: string }).token;
}

/** gotrue's refresh grant with this token: the status says whether the session still lives (200) or was ended (4xx). */
export async function refreshStatus(refreshToken: string): Promise<number> {
  const stack = readStackEnv();
  const res = await fetch(`${stack.apiUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: stack.publishableKey, "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  return res.status;
}

// ===================================================================================================================
// 004: seasons and divisions over HTTP, as an MFA-checked admin (contracts/api.md). Every helper asserts the success
// status, so a test that is about a refusal calls `actor.post(...)` itself.
// ===================================================================================================================

/** A fresh org with one MFA-checked first admin (`tag` makes the sign-in label unique). */
export async function newAdminOrg(
  w: World,
  tag: string,
  opts: { orgName?: string } = {},
): Promise<{ org: Org; admin: Actor; mfa: MfaSetup }> {
  const org = await createOrg(w, opts.orgName === undefined ? {} : { orgName: opts.orgName });
  const admin = await w.signIn(`${tag}-${letters(4)}`);
  const mfa = await setUpFirstAdmin(w, admin, org.orgId);
  return { org, admin, mfa };
}

/** `iso` plus `days` calendar days, as `YYYY-MM-DD` (UTC arithmetic on a date-only value: no zone involved). */
export function shiftIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The org's today (America/Chicago, ADR 0013) as the API reports it on the org page. */
export async function orgToday(admin: Actor, orgId: string): Promise<string> {
  return (await orgDetail(admin, orgId)).seasons.today;
}

/**
 * A valid create body; `over` replaces fields. The id is new unless given (a retry reuses it). `copyTeams` (005) is
 * false unless given, so 004's tests keep copying divisions only.
 */
export function seasonBody(over: Partial<SeasonCreateRequest> = {}): SeasonCreateRequest {
  const { copyTeams = false, ...rest } = over;
  return {
    id: randomUUID(),
    name: `Season ${letters(6)}`,
    sport: "tackle_football",
    startDate: "2027-08-03",
    endDate: "2027-11-14",
    ageAsOf: "2027-09-01",
    copyFromSeasonId: null,
    copyTeams,
    ...rest,
  };
}

/** A valid division body (grade 3 to 4, 100 lb); `over` replaces fields. */
export function divisionBody(over: Partial<DivisionCreateRequest> = {}): DivisionCreateRequest {
  return {
    id: randomUUID(),
    name: `Div ${letters(5)}`,
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
    ...over,
  };
}

/** A valid team body (a new id and a letters-only name); `over` replaces fields. The id is reused on a retry. */
export function teamBody(over: Partial<TeamCreateRequest> = {}): TeamCreateRequest {
  return { id: randomUUID(), name: `Team ${letters(5)}`, ...over };
}

/** POST .../divisions/:divisionId/teams (005); asserts 201 and returns the whole season page. */
export async function addTeam(
  admin: Actor,
  orgId: string,
  seasonId: string,
  divisionId: string,
  over: Partial<TeamCreateRequest> = {},
): Promise<SeasonDetail> {
  return parsed(
    await admin.post(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/divisions/${divisionId}/teams`,
      teamBody(over),
    ),
    201,
    SeasonDetail,
  );
}

/** The four HCYFL grade divisions of the spec's US1 independent test (K-2 75 lb, 3rd-4th 100, 5th 120, 6th 130). */
export const HCYFL_DIVISIONS = [
  { name: "K-2nd", rangeFrom: 0, rangeTo: 2, weightLimitLb: 75 },
  { name: "3rd-4th", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  { name: "5th", rangeFrom: 5, rangeTo: 5, weightLimitLb: 120 },
  { name: "6th", rangeFrom: 6, rangeTo: 6, weightLimitLb: 130 },
] as const;

/** POST /v1/admin/orgs/:orgId/seasons; asserts 201 and returns the parsed `SeasonDetail`. */
export async function createSeason(
  admin: Actor,
  orgId: string,
  over: Partial<SeasonCreateRequest> = {},
): Promise<SeasonDetail> {
  return parsed(
    await admin.post(`/v1/admin/orgs/${orgId}/seasons`, seasonBody(over)),
    201,
    SeasonDetail,
  );
}

/** POST .../divisions; asserts 201 and returns the whole season page. */
export async function addDivision(
  admin: Actor,
  orgId: string,
  seasonId: string,
  over: Partial<DivisionCreateRequest> = {},
): Promise<SeasonDetail> {
  return parsed(
    await admin.post(`/v1/admin/orgs/${orgId}/seasons/${seasonId}/divisions`, divisionBody(over)),
    201,
    SeasonDetail,
  );
}

/** The four HCYFL divisions, added one by one; returns the last season page. */
export async function addHcyflDivisions(
  admin: Actor,
  orgId: string,
  seasonId: string,
): Promise<SeasonDetail> {
  let last: SeasonDetail | undefined;
  for (const d of HCYFL_DIVISIONS)
    last = await addDivision(admin, orgId, seasonId, { ...d, basis: "grade" });
  return last as SeasonDetail;
}

export async function seasonDetail(
  admin: Actor,
  orgId: string,
  seasonId: string,
): Promise<SeasonDetail> {
  return parsed(await admin.get(`/v1/admin/orgs/${orgId}/seasons/${seasonId}`), 200, SeasonDetail);
}

/** PATCH a season as `admin`; asserts 200. `expectedVersion` defaults to the season's current version. */
export async function updateSeasonAs(
  admin: Actor,
  orgId: string,
  seasonId: string,
  patch: Omit<SeasonUpdateRequest, "expectedVersion">,
  expectedVersion?: number,
): Promise<SeasonDetail> {
  const version = expectedVersion ?? (await seasonDetail(admin, orgId, seasonId)).version;
  return parsed(
    await admin.patch(`/v1/admin/orgs/${orgId}/seasons/${seasonId}`, {
      ...patch,
      expectedVersion: version,
    }),
    200,
    SeasonDetail,
  );
}

/** The id of the division called `name` on a season page (fails the test when it is not there). */
export function divisionIdOf(season: SeasonDetail, name: string): string {
  const row = season.divisions.find((d) => d.name === name);
  expect(row, `division ${name} is on the season page`).toBeDefined();
  return (row as { id: string }).id;
}

/** `GET …/activity` as `admin`, newest first (up to 50). */
export async function orgActivityItems(admin: Actor, orgId: string) {
  return parsed(
    await admin.get(`/v1/admin/orgs/${orgId}/activity`, { query: { limit: 50 } }),
    200,
    OrgActivityResponse,
  ).items;
}

/** The id of the team called `name` (any division, archived included) on a season page. */
export function teamIdOf(season: SeasonDetail, name: string): string {
  const row = season.divisions.flatMap((d) => d.teams).find((t) => t.name === name);
  expect(row, `team ${name} is on the season page`).toBeDefined();
  return (row as { id: string }).id;
}
