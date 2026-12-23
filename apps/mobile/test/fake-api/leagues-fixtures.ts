/**
 * 008b stage-4 fixtures and a league-aware fake API, written from specs/008b-league-admin (contracts/api.md) before the
 * screens or the mobile lane's own `fake-api/leagues.ts` exist. It wraps `newApi(...)` and answers the league routes
 * itself; everything else goes to the shared fake API. When the mobile lane lands `fake-api/leagues.ts` this file can
 * stay (its world is separate) or the tests can move over.
 *
 * World (spec "Example data"): HCYFL (Hill Country Youth Football and Cheer) with four members, one admin (Carla Mendez,
 * the signed-in adult) and an open invite for Glenn Hartley; CTYFL with one member; Wimberley Youth Football is
 * standalone. Quirks kept: names that sort differently by case or by article, a league with no members, an id that is
 * a standalone org's (never a league's).
 */
import type {
  AdminInviteLookupResponse,
  LeagueActivityItem,
  LeagueDetail,
  LeagueSummary,
  MeResponse,
  OrgDetail,
} from "@sm/contracts";
import type { FakeApi, FakeCall, FakeFailure, FakeWorld, HttpMethod } from "../_helpers";
import { newApi } from "../_support";
import { adminWorld } from "../admin-fixtures";
import { aliceMe } from "../fixtures";

export const LID = {
  hcyfl: "1ea00000-0000-4000-8000-0000000000c1",
  ctyfl: "1ea00000-0000-4000-8000-0000000000c2",
  empty: "1ea00000-0000-4000-8000-0000000000c3",
  /** A league the caller is not an admin of and the fake has never heard of. */
  unknown: "1ea00000-0000-4000-8000-0000000000ff",
  /** A standalone org's id: never a league's, so every league route answers 404 for it. */
  wimberleyOrg: "0a000000-0000-4000-8000-0000000000d1",
  carla: "ab000000-0000-4000-8000-0000000000c1",
  glenn: "ad000000-0000-4000-8000-0000000000c1",
} as const;

export const HCYFL_NAME = "Hill Country Youth Football and Cheer";
export const CTYFL_NAME = "Central Texas Youth Football League";

/** A well-formed 43-char league invite token. Fake. */
export const LEAGUE_TOKEN = "LeagueTokenForTestsOnly_".padEnd(43, "x");

const orgId = (n: number) => `0a000000-0000-4000-8000-0000000000e${n}`;
/** HCYFL's four member orgs, as the API returns them: by name then id. */
export const HCYFL_MEMBERS = [
  { id: orgId(1), name: "Boerne Youth Chargers" },
  { id: orgId(2), name: "Comfort Youth Bobcats" },
  { id: orgId(3), name: "Fredericksburg Youth Football" },
  { id: orgId(4), name: "Kerrville Youth Football" },
] as const;

export const LEAGUE_PERMISSIONS = [
  "league.read",
  "league_admins.read",
  "league_activity.read",
] as const;

/** The signed-in adult in the league tests: Carla Mendez. */
export const carlaMe = (orgCount: number, leagueCount: number): MeResponse =>
  ({
    ...aliceMe,
    profile: {
      ...(aliceMe.profile as NonNullable<MeResponse["profile"]>),
      firstName: "Carla",
      lastName: "Mendez",
    },
    admin: { orgCount, leagueCount, receivesUpdates: orgCount > 0 },
  }) as MeResponse;

export function leagueActivityItem(over: Partial<LeagueActivityItem> = {}): LeagueActivityItem {
  return {
    id: "5001",
    at: "2026-11-28T09:30:00.000Z",
    actor: { kind: "operator" },
    action: "league_invite.created",
    subject: { name: "Glenn Hartley" },
    org: null,
    changes: [],
    method: null,
    role: { label: "League admin" },
    ...over,
  } as LeagueActivityItem;
}

/**
 * Newest first. Sentences (data-model §4 and the spec's edge cases):
 *  5005 "The Sports app team invited Glenn Hartley to be a league admin"
 *  5004 "Dana Whitfield joined as a league admin"
 *  5003 "The Sports app team moved Kerrville Youth Football from <CTYFL> to <HCYFL>"
 *  5002 "Dana Whitfield set up a second sign-in step with a passkey"
 *  5001 "The Sports app team renamed the league from HCYFL to <HCYFL>"
 */
export function leagueActivityFeed(count = 5): LeagueActivityItem[] {
  const all = [
    leagueActivityItem({ id: "5005", at: "2026-12-03T09:00:00.000Z" }),
    leagueActivityItem({
      id: "5004",
      at: "2026-12-02T09:00:00.000Z",
      actor: { kind: "adult", name: "Dana Whitfield", isMe: false },
      action: "league_invite.accepted",
      subject: null,
    }),
    leagueActivityItem({
      id: "5003",
      at: "2026-12-01T09:00:00.000Z",
      action: "org.league_changed",
      subject: null,
      role: null,
      org: { name: "Kerrville Youth Football" },
      changes: [{ field: "league", before: CTYFL_NAME, after: HCYFL_NAME }],
    }),
    leagueActivityItem({
      id: "5002",
      at: "2026-11-30T09:00:00.000Z",
      actor: { kind: "adult", name: "Dana Whitfield", isMe: false },
      action: "admin.mfa_enrolled",
      subject: null,
      role: null,
      method: "passkey",
    }),
    leagueActivityItem({
      id: "5001",
      at: "2026-11-29T09:00:00.000Z",
      action: "league.renamed",
      subject: null,
      role: null,
      changes: [{ field: "name", before: "HCYFL", after: HCYFL_NAME }],
    }),
  ];
  return all.slice(0, count);
}

export const carlaRow = {
  membershipId: LID.carla,
  firstName: "Carla",
  lastName: "Mendez",
  isMe: true,
  since: "2026-12-01T10:00:00.000Z",
  roleLabel: "League admin",
};
export const glennInvite = {
  inviteId: LID.glenn,
  inviteeName: "Glenn Hartley",
  createdAt: "2026-12-02T10:00:00.000Z",
  expiresAt: "2026-12-09T10:00:00.000Z",
};

export function hcyfl(over: Partial<LeagueDetail> = {}): LeagueDetail {
  const members = over.members ?? [...HCYFL_MEMBERS];
  return {
    id: LID.hcyfl,
    name: HCYFL_NAME,
    memberOrgCount: members.length,
    members,
    admins: [carlaRow],
    openInvites: [glennInvite],
    activity: leagueActivityFeed(5),
    permissions: [...LEAGUE_PERMISSIONS],
    ...over,
  } as LeagueDetail;
}

export function ctyfl(over: Partial<LeagueDetail> = {}): LeagueDetail {
  const members = over.members ?? [{ id: orgId(5), name: "Round Rock Youth Football" }];
  return {
    id: LID.ctyfl,
    name: CTYFL_NAME,
    memberOrgCount: members.length,
    members,
    admins: [{ ...carlaRow, membershipId: "ab000000-0000-4000-8000-0000000000c2" }],
    openInvites: [],
    activity: [],
    permissions: [...LEAGUE_PERMISSIONS],
    ...over,
  } as LeagueDetail;
}

/** A league with no member organizations (spec edge case). */
export const emptyLeague = (): LeagueDetail =>
  hcyfl({
    id: LID.empty,
    name: "Brand New League",
    members: [],
    memberOrgCount: 0,
    openInvites: [],
    activity: [],
  });

export interface LeagueEntry {
  detail: LeagueDetail;
  /** `LeagueSummary.roleLabels`: the league roles I hold here. */
  roleLabels?: string[];
}

export interface LeagueState {
  /** The leagues the caller is a league admin of; change it between requests to model a refetch. */
  entries: LeagueEntry[];
  /** Full league activity, newest first, by league id (the page shows `LeagueDetail.activity`). */
  activity: Record<string, LeagueActivityItem[]>;
  /** `POST /v1/admin-invites/lookup` answers for league tokens (a token not listed goes to the shared fake). */
  lookups: Record<string, AdminInviteLookupResponse>;
}

export interface LeagueApi extends FakeApi {
  readonly leagues: LeagueState;
  /** Hold `GET /v1/admin/leagues` until the returned function is called (the "render waits for both queries" test). */
  holdLeagueList(): () => void;
}

const summaryOf = (e: LeagueEntry): LeagueSummary => ({
  id: e.detail.id,
  name: e.detail.name,
  memberOrgCount: e.detail.members.length,
  roleLabels: e.roleLabels ?? ["League admin"],
});

const reply = (status: number, body?: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (body === undefined ? "" : JSON.stringify(body)),
});
const error = (status: number, code: string) => reply(status, { error: { code, message: "fake" } });

/**
 * The shared fake API (`newApi(world)`), plus the league routes of contracts/api.md:
 * `GET /v1/admin/leagues`, `GET /v1/admin/leagues/{id}`, `GET /v1/admin/leagues/{id}/activity?cursor&limit`, and the
 * league states of `POST /v1/admin-invites/{lookup,accept,decline}` for tokens in `leagues.lookups`.
 * `api.fail(...)` and `api.setOffline(...)` apply to these routes too; every request is in `api.calls`.
 */
export function leagueApi(
  world: Partial<FakeWorld>,
  init: { entries?: LeagueEntry[] | LeagueDetail[]; lookups?: LeagueState["lookups"] } = {},
): LeagueApi {
  const base = newApi(world);
  const impl = base as unknown as {
    handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
  };
  const inner = impl.handle.bind(base);
  const entries = (init.entries ?? []).map((e) => ("detail" in e ? e : { detail: e }));
  const state: LeagueState = { entries, activity: {}, lookups: init.lookups ?? {} };
  const failures: {
    method: HttpMethod;
    path: string | RegExp;
    failure: FakeFailure;
    left: number;
  }[] = [];
  let offline = false;
  let gate: Promise<void> | null = null;

  const origFail = base.fail.bind(base);
  base.fail = (method, path, failure, times = 1) => {
    failures.push({ method, path, failure, left: times });
    origFail(method, path, failure, times);
  };
  const origOffline = base.setOffline.bind(base);
  base.setOffline = (value) => {
    offline = value;
    origOffline(value);
  };

  const matches = (path: string, want: string | RegExp) => {
    const bare = path.split("?")[0] as string;
    return typeof want === "string"
      ? path === want || bare === want
      : want.test(path) || want.test(bare);
  };

  impl.handle = async (input, opts = {}) => {
    const method = (opts.method ?? "GET").toUpperCase() as HttpMethod;
    const url = new URL(String(input));
    const bare = url.pathname;
    const body = typeof opts.body === "string" ? JSON.parse(opts.body) : undefined;
    const token = (body as { token?: string } | undefined)?.token ?? "";
    // 046: the listing setting is `fake-api/clubs.ts`'s.
    const leagueRoute = /^\/v1\/admin\/leagues(\/|$)/.test(bare) && !bare.endsWith("/listing");
    const inviteRoute =
      /^\/v1\/admin-invites\/(lookup|accept|decline)$/.test(bare) && token in state.lookups;
    if (!leagueRoute && !inviteRoute) return inner(input, opts);

    await Promise.resolve();
    if (offline) throw new TypeError("Network request failed");
    (base.calls as FakeCall[]).push({
      method,
      path: `${url.pathname}${url.search}`,
      ...(body !== undefined ? { body } : null),
    });
    const hit = failures.find(
      (f) => f.left > 0 && f.method === method && matches(`${url.pathname}${url.search}`, f.path),
    );
    if (hit) {
      hit.left -= 1;
      if (hit.failure === "network") throw new TypeError("Network request failed");
      return error(hit.failure.status, hit.failure.code);
    }

    if (inviteRoute) {
      const found = state.lookups[token] as AdminInviteLookupResponse;
      if (bare.endsWith("/lookup")) return reply(200, found);
      if (found.state === "wrong_address") return error(403, "invite_wrong_address");
      if (found.state === "no_email") return error(410, "invite_no_email");
      if (bare.endsWith("/decline"))
        return found.state === "valid_league" ? reply(204) : error(410, "invite_invalid");
      if (found.state === "valid_league") return reply(200, { state: "admin" });
      if (found.state === "already_league_admin")
        return reply(200, { state: "already_league_admin" });
      return error(410, "invite_invalid");
    }

    if (method !== "GET") return error(404, "not_found");
    if (bare === "/v1/admin/leagues") {
      if (gate) await gate;
      return reply(200, {
        leagues: [...state.entries]
          .sort((a, b) => a.detail.name.localeCompare(b.detail.name))
          .map(summaryOf),
      });
    }
    const m = /^\/v1\/admin\/leagues\/([^/]+)(\/activity)?$/.exec(bare);
    const entry = state.entries.find((e) => e.detail.id === m?.[1]);
    if (!m || !entry) return error(404, "not_found");
    if (!m[2]) return reply(200, { ...entry.detail, memberOrgCount: entry.detail.members.length });
    const all = state.activity[entry.detail.id] ?? entry.detail.activity;
    const limit = Number(url.searchParams.get("limit") ?? 20);
    const start = Number(url.searchParams.get("cursor") ?? 0);
    const next = start + limit;
    return reply(200, {
      items: all.slice(start, start + limit),
      nextCursor: next < all.length ? String(next) : null,
    });
  };

  const api = base as LeagueApi & { leagues: LeagueState };
  Object.defineProperty(api, "leagues", { value: state });
  Object.defineProperty(api, "holdLeagueList", {
    value: () => {
      let release: () => void = () => {};
      gate = new Promise<void>((resolve) => {
        release = () => {
          gate = null;
          resolve();
        };
      });
      return release;
    },
  });
  return api;
}

/**
 * A world where the caller (Carla) administers `orgs` and `leagueCount` leagues; the leagues themselves are `leagueApi`'s
 * entries. `me.admin.leagueCount` is what the Admin tab reads.
 */
export function leagueWorld(orgs: OrgDetail[], leagueCount: number): Partial<FakeWorld> {
  const w = adminWorld(orgs);
  return { ...w, me: carlaMe(orgs.length, leagueCount) };
}
