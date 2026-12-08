/**
 * 012 (specs/012-team-chat T011): helpers for the team chat integration tests. Additive: `_util.ts`, `_roster-util.ts`, `_schedule-util.ts`
 * and the others are untouched. The base world is 011's `scheduleWorld` (rosters, coaches, families); `chatWorld` adds the chat people.
 *
 * Everything here goes through the public routes (contracts/api.md "Endpoints") except what the API refuses to do on purpose:
 * `oldConsent` (an old wording version, which the API stops sending), `setPostCreatedAt` (the 15-minute window, quickstart step 8)
 * and the read-only looks at `app.push_outbox` and the audit log.
 *
 * The cast (no names are random where a test types a name into a post): hal and marcus are org admins, ida is an admin who is head coach of
 * "6th Navy", luis (head) and kendra (assistant) coach Navy, ray (head) coaches Gold; tanya and rob are the guardians of Tess on Navy; gail is
 * the guardian of Gus on Gold. Navy's families are therefore exactly {tanya, rob}: `familyCount` is 2.
 */
import { randomUUID } from "node:crypto";
import { ChatPostResponse, type ChatPost as ChatPostT } from "@sm/contracts";
import { expect } from "vitest";
import type { Actor, ApiResponse, World } from "./_harness.js";
import { fullName } from "./_league-util.js";
import { coachOf, D34, enrol, GOLD, NAVY, putOn, WHITE } from "./_roster-util.js";
import { adminScope, type ScheduleWorld, scheduleWorld } from "./_schedule-util.js";
import { addCoAdminWithMfa, addTeam, assignStaff, parsed, teamIdOf } from "./_util.js";

export { type IsolationWorld, isolationWorld, MUST_TEAM, WIM_TEAM } from "./_schedule-util.js";
export { D34, fullName, GOLD, NAVY, WHITE };
export const SIXTH = "6th Navy";

// --- the world ----------------------------------------------------------------------------------------------------------------------------

export interface ChatWorld extends ScheduleWorld {
  hal: Actor;
  marcus: Actor;
  /** an org admin (MFA-checked) who is also head coach of `SIXTH`, not a member of Navy */
  ida: Actor;
  luis: Actor;
  kendra: Actor;
  ray: Actor;
  tanya: Actor;
  rob: Actor;
  gail: Actor;
  tess: { registrationId: string; childId: string };
  gus: { registrationId: string; childId: string };
  navy: string;
  gold: string;
  sixth: string;
  luisAssignmentId: string;
  kendraAssignmentId: string;
  luisMembershipId: string;
  kendraMembershipId: string;
}

/**
 * 011's `scheduleWorld` with Navy, Gold, White and 6th Navy, plus the chat cast. Every person has a real name (`fullName`) so a post can
 * mention them as "@First Last" (research R14: the snapshot is `app.display_name`, `first_name || ' ' || last_name`).
 */
export async function chatWorld(w: World, tag: string): Promise<ChatWorld> {
  const sw = await scheduleWorld(w, tag, { teams: [NAVY, GOLD, WHITE, SIXTH] });
  const luis = await coachOf(w, sw, `${tag}-luis`, NAVY, "head", {
    firstName: "Luis",
    lastName: "Ortega",
  });
  const kendra = await coachOf(w, sw, `${tag}-kendra`, NAVY, "assistant", {
    firstName: "Kendra",
    lastName: "Price",
  });
  const ray = await coachOf(w, sw, `${tag}-ray`, GOLD, "head", {
    firstName: "Ray",
    lastName: "Dawson",
  });
  const person = (label: string, firstName: string, lastName: string, phone: string) =>
    w.signIn(`${tag}-${label}`, { profile: { firstName, lastName, phone } });
  const marcus = await person("marcus", "Marcus", "Reyes", "+15125550177");
  await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
  const ida = await person("ida", "Ida", "Lund", "+15125550178");
  await addCoAdminWithMfa(sw.admin, sw.org.orgId, ida);
  await assignStaff(
    sw.admin,
    sw.org.orgId,
    sw.seasonId,
    sw.team[SIXTH] as string,
    ida.userId,
    "head",
  );
  const tanya = await person("tanya", "Tanya", "Brooks", "+15125550181");
  const rob = await person("rob", "Rob", "Brooks", "+15125550182");
  const gail = await person("gail", "Gail", "Hart", "+15125550183");
  const tess = await enrol(w, sw, tanya, {
    first: "Tess",
    last: "Brooks",
    grade: "3",
    division: D34,
  });
  await w.addGuardian(tess.childId, tanya, rob);
  await putOn(sw, tess.registrationId, NAVY);
  const gus = await enrol(w, sw, gail, { first: "Gus", last: "Hart", grade: "4", division: D34 });
  await putOn(sw, gus.registrationId, GOLD);
  return {
    ...sw,
    hal: sw.admin,
    marcus,
    ida,
    luis: luis.coach,
    kendra: kendra.coach,
    ray: ray.coach,
    tanya,
    rob,
    gail,
    tess,
    gus,
    navy: sw.team[NAVY] as string,
    gold: sw.team[GOLD] as string,
    sixth: sw.team[SIXTH] as string,
    luisAssignmentId: luis.assignmentId,
    kendraAssignmentId: kendra.assignmentId,
    luisMembershipId: luis.membershipId,
    kendraMembershipId: kendra.membershipId,
  };
}

// --- cursors ----------------------------------------------------------------------------------------------------------------------------

/** A cursor as contracts/api.md ChatCursor describes it: base64url of `{"v":1,"s":"<digits>"}` (posts) or `{"v":1,"r":"<digits>"}` (changes). */
export const cursorOf = (kind: "s" | "r", digits: string): string =>
  Buffer.from(JSON.stringify({ v: 1, [kind]: digits }), "utf8").toString("base64url");

// --- requests -----------------------------------------------------------------------------------------------------------------------------

const room = (teamId: string) => `/v1/chat/rooms/${teamId}`;

export interface SendOver {
  postId?: string;
  quotePostId?: string | null;
  mentionAdultIds?: string[];
}
export const sendBody = (text: string, over: SendOver = {}) => ({
  postId: over.postId ?? randomUUID(),
  text,
  quotePostId: over.quotePostId ?? null,
  mentionAdultIds: over.mentionAdultIds ?? [],
});

export const send = (actor: Actor, teamId: string, text: string, over: SendOver = {}) =>
  actor.post(`${room(teamId)}/posts`, sendBody(text, over));
/** A send that must be 201: the post, parsed with the strict `ChatPost`. */
export async function sendOk(actor: Actor, teamId: string, text: string, over: SendOver = {}) {
  const body = sendBody(text, over);
  const res = await actor.post(`${room(teamId)}/posts`, body);
  const out = parsed(res, 201, ChatPostResponse);
  expect(out.replayed).toBe(false);
  return { post: out.post, postId: body.postId, body };
}

export const posts = (actor: Actor, teamId: string, query: Record<string, string | number> = {}) =>
  actor.get(`${room(teamId)}/posts`, { query });
export const changes = (actor: Actor, teamId: string, since: string, viewer = randomUUID()) =>
  actor.get(`${room(teamId)}/changes`, { query: { since, viewer } });
export const header = (actor: Actor, teamId: string) => actor.get(room(teamId));
export const people = (actor: Actor, teamId: string) => actor.get(`${room(teamId)}/people`);
export const rooms = (actor: Actor) => actor.get("/v1/chat/rooms");
export const badge = (actor: Actor) => actor.get("/v1/chat/badge");
export const consentAsks = (actor: Actor, installationId = actor.installationId) =>
  actor.get("/v1/chat/consent-asks", { query: { installationId } });
export const markRead = (actor: Actor, teamId: string, through: string) =>
  actor.post(`${room(teamId)}/read`, { through });
export const mute = (actor: Actor, teamId: string, muted: boolean) =>
  actor.put(`${room(teamId)}/mute`, { muted });
export const edit = (
  actor: Actor,
  postId: string,
  expectedVersion: number,
  text: string,
  mentionAdultIds: string[] = [],
) => actor.patch(`/v1/chat/posts/${postId}`, { expectedVersion, text, mentionAdultIds });
export const remove = (actor: Actor, postId: string, reportId?: string) =>
  actor.post(`/v1/chat/posts/${postId}/remove`, reportId === undefined ? {} : { reportId });
export const react = (actor: Actor, postId: string, emoji: string, on = true) =>
  on
    ? actor.put(`/v1/chat/posts/${postId}/reactions/${emoji}`)
    : actor.delete(`/v1/chat/posts/${postId}/reactions/${emoji}`);
export const reactors = (actor: Actor, postId: string) =>
  actor.get(`/v1/chat/posts/${postId}/reactions`);
export const postRoom = (actor: Actor, postId: string) =>
  actor.get(`/v1/chat/posts/${postId}/room`);
export const report = (
  actor: Actor,
  postId: string,
  reportId: string = randomUUID(),
  note: string | null = null,
) => actor.post(`/v1/chat/posts/${postId}/report`, { reportId, note });
const reportUrl = (orgId: string, reportId: string) =>
  `/v1/admin/orgs/${orgId}/chat-reports/${reportId}`;
export const reportDetail = (actor: Actor, orgId: string, reportId: string) =>
  actor.get(reportUrl(orgId, reportId));
export const closeReport = (
  actor: Actor,
  orgId: string,
  reportId: string,
  expectedVersion: number,
) => actor.post(`${reportUrl(orgId, reportId)}/close`, { expectedVersion });

/** The error body of a response: `{ code, message, fields?, conflict? }`. */
export function errorOf(res: ApiResponse) {
  return (
    res.body as {
      error: {
        code: string;
        message: string;
        fields?: Record<string, string>;
        conflict?: { changedBy?: unknown; changedAt?: string };
      };
    }
  ).error;
}
/** Asserts status and public error code of a refusal. */
export function expectRefused(res: ApiResponse, status: number, code: string): void {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(errorOf(res).code, JSON.stringify(res.body)).toBe(code);
}

/** The newest post of the room as the actor sees it (`anchor=latest`). */
export async function latestPosts(actor: Actor, teamId: string, limit = 100): Promise<ChatPostT[]> {
  const res = await posts(actor, teamId, { anchor: "latest", limit });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { posts: ChatPostT[] }).posts;
}

// --- the positive control -----------------------------------------------------------------------------------------------------------------

/** What a refusal must not leak: ids, texts and names seen in a body the controlling persona may read. */
export function markersIn(body: unknown): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, key = ""): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x, key);
      return;
    }
    if (v === null || typeof v !== "object") {
      if (
        typeof v === "string" &&
        ["text", "currentText", "removedText", "preview"].includes(key) &&
        v !== ""
      )
        out.add(v);
      return;
    }
    const o = v as Record<string, unknown>;
    if (typeof o.id === "string" && ("sender" in o || "cursor" in o)) out.add(o.id);
    if (typeof o.adultId === "string") out.add(o.adultId);
    for (const [k, x] of Object.entries(o)) walk(x, k);
  };
  walk(body);
  return [...out];
}

/**
 * A refusal that proves something: `res` is the answer under test (404 `not_found` by default; 410 `gone`, 403 `mfa_required`), `control` the
 * answer of someone allowed on the same endpoint and the same data. The control must be a success that shows at least one post, person or
 * room, so an unbuilt route (which already answers 404) cannot satisfy a negative case alone, and nothing the control shows may be in the
 * refusal.
 */
export function expectHidden(
  res: ApiResponse,
  control: ApiResponse,
  status: 404 | 410 | 403 = 404,
): void {
  expect([200, 201], `positive control: ${JSON.stringify(control.body)}`).toContain(control.status);
  const seen = markersIn(control.body);
  expect(
    seen.length,
    "the positive control shows at least one post, person or text",
  ).toBeGreaterThanOrEqual(1);
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const code = status === 404 ? "not_found" : status === 410 ? "gone" : "mfa_required";
  expect(errorOf(res).code).toBe(code);
  const text = JSON.stringify(res.body);
  for (const m of seen) expect(text).not.toContain(m);
}

// --- push, consent, outbox ----------------------------------------------------------------------------------------------------------------

/** This phone's registration with the guardian wording of 012 (`push.guardian_notices.v2`), as the API now sends it. */
export async function guardianV2(actor: Actor): Promise<void> {
  const put = await actor.put(`/v1/push-registrations/${actor.installationId}`, {
    expoPushToken: actor.pushToken,
    platform: "ios",
    consentWordingVersion: "push.guardian_notices.v2",
  });
  expect(put.status, JSON.stringify(put.body)).toBe(204);
}

/** This phone's registration (no consent yet), then a consent answer through `POST /v1/consent`. */
export async function pushConsent(
  actor: Actor,
  purpose: "staff_notices" | "admin_notices" | "guardian_notices",
  wording: string,
  granted = true,
): Promise<void> {
  const put = await actor.put(`/v1/push-registrations/${actor.installationId}`, {
    expoPushToken: actor.pushToken,
    platform: "ios",
  });
  expect(put.status, JSON.stringify(put.body)).toBe(204);
  const c = await actor.post("/v1/consent", {
    installationId: actor.installationId,
    channel: "push",
    purpose,
    granted,
    consentWordingVersion: wording,
  });
  expect(c.status, JSON.stringify(c.body)).toBe(204);
}
export const staffV3 = (a: Actor, granted = true) =>
  pushConsent(a, "staff_notices", "push.staff_notices.v3", granted);
export const adminV2 = (a: Actor, granted = true) =>
  pushConsent(a, "admin_notices", "push.admin_notices.v2", granted);

/**
 * A consent row on an OLD wording version, inserted through SQL: `app.record_consent_for` still accepts it, the API's `RecordConsentRequest`
 * refuses it (contracts "Consent", as 011's `consentV1`). The phone is registered through the API first. `consent_event` has no audit trigger.
 */
export async function oldConsent(
  w: World,
  actor: Actor,
  purpose: "guardian_notices" | "staff_notices" | "admin_notices",
  version: string,
  granted = true,
): Promise<void> {
  const put = await actor.put(`/v1/push-registrations/${actor.installationId}`, {
    expoPushToken: actor.pushToken,
    platform: "ios",
  });
  expect(put.status, JSON.stringify(put.body)).toBe(204);
  await w.sql(
    `insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
     values ($1::uuid, 'push', $2::text::app.consent_purpose, $3::uuid, $4, $5)`,
    [actor.userId, purpose, actor.installationId, granted, version],
  );
}

export interface OutboxRow {
  adultId: string;
  status: string;
}
/** The outbox rows of a chat post (one per phone of each recipient), by adult, oldest first. Owner read. */
export async function outboxForPost(w: World, postId: string): Promise<OutboxRow[]> {
  const rows = await w.sql<{ adult_id: string; status: string }>(
    `select r.adult_id, o.status::text as status
       from app.push_outbox o join app.push_registration r on r.id = o.push_registration_id
      where o.chat_post_id = $1::uuid order by o.id`,
    [postId],
  );
  return rows.map((r) => ({ adultId: r.adult_id, status: r.status }));
}
export const statusFor = (rows: readonly OutboxRow[], who: Actor): string[] =>
  rows.filter((r) => r.adultId === who.userId).map((r) => r.status);

/** Messages the fake sender got for this actor's phone since the last `w.push.clear()`. */
export const sentTo = (w: World, a: Actor) => w.push.messages.filter((m) => m.to === a.pushToken);

/** Let the dispatcher finish what is pending, forget it, run `act`, dispatch again (as 011's push tests). */
export async function dispatched(w: World, act: () => Promise<void>): Promise<void> {
  await w.runDispatcher();
  w.push.clear();
  await act();
  await w.runDispatcher();
}

// --- time ---------------------------------------------------------------------------------------------------------------------------------

/**
 * Moves a post's `created_at` back (the edit window, quickstart step 8). As the owner, in ONE statement (a DO block: `w.sql` refuses `begin`), with triggers skipped for that
 * transaction only (`set local` through EXECUTE): `chat_post_guard` refuses created_at changes and the audit-coverage trigger would fail at commit. The CHECKs still apply.
 * Sent as one simple-protocol batch, so the id is validated and inlined.
 */
export async function setPostCreatedAt(
  w: World,
  postId: string,
  minutesAgo: number,
): Promise<void> {
  expect(postId).toMatch(/^[0-9a-f-]{36}$/);
  expect(Number.isInteger(minutesAgo)).toBe(true);
  await w.sql(
    `do $do$ begin
       execute 'set local session_replication_role = replica';
       update app.chat_post set created_at = now() - interval '${minutesAgo} minutes' where id = '${postId}';
     end $do$`,
  );
}

// --- notices and audit --------------------------------------------------------------------------------------------------------------------

export interface RawChatNotice {
  id: string;
  kind: string;
  audience: string;
  organizationId: string | null;
  params: Record<string, string>;
  target: { type: string; organizationId?: string; reportId?: string };
}
/** Every notice of the actor (pinned ones too, all pages), raw, newest first. */
export async function allNoticesRaw(actor: Actor): Promise<RawChatNotice[]> {
  const out = new Map<string, RawChatNotice>();
  let cursor: string | null = null;
  do {
    const query: Record<string, string | number> = { limit: 50 };
    if (cursor) query.cursor = cursor;
    const res = await actor.get<{
      items: RawChatNotice[];
      pinned?: RawChatNotice[];
      nextCursor: string | null;
    }>("/v1/notices", { query });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    for (const n of [...(cursor ? [] : (res.body.pinned ?? [])), ...res.body.items])
      out.set(n.id, n);
    cursor = res.body.nextCursor;
  } while (cursor);
  return [...out.values()];
}
export const noticesOfKind = async (actor: Actor, kind: string) =>
  (await allNoticesRaw(actor)).filter((n) => n.kind === kind);

export interface ChatAuditRow {
  action: string;
  actor_adult_id: string | null;
  team_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}
/** The chat audit entries of a team (owner read), oldest first (`chat_post.*`, `chat_report.*`). */
export async function chatAudit(w: World, teamId: string): Promise<ChatAuditRow[]> {
  return w.sql<ChatAuditRow & Record<string, unknown>>(
    `select action, actor_adult_id, team_id, before, after from audit.entry
      where team_id = $1::uuid and (action like 'chat\\_post.%' or action like 'chat\\_report.%') order by id`,
    [teamId],
  );
}

/** An empty team (no players, staff or events) in Navy's division, for an admin-only room (archive and delete need nothing on it). */
export async function emptyTeam(sw: ChatWorld, name: string): Promise<string> {
  return teamIdOf(
    await addTeam(sw.admin, sw.org.orgId, sw.seasonId, sw.division[D34] as string, { name }),
    name,
  );
}

export { adminScope };
export const names = (...a: Actor[]): string[] => a.map(fullName);
