/**
 * `createFakeApi()`: a stateful, contract-typed stand-in for apps/api, spoken to over `fetch`.
 * `renderApp` installs `api.handle` as `globalThis.fetch`, so screens go through the real client.
 *
 * Per-area handlers live in `./<area>.ts` and are listed in AREAS below. A lane that needs a new endpoint
 * adds `route(...)` calls to its area file (or a new file plus one line here). Handlers read and write
 * `ctx.world`; failures and offline mode are injected from the outside (see FakeApi).
 */
import type { ActivityItem, ChildDetail, MeResponse, NoticeItem } from "@sm/contracts";
import type { FakeApi, FakeCall, FakeFailure, FakeWorld, HttpMethod } from "../_helpers";
import { aliceMe } from "../fixtures";
import { installAccount } from "./account";
import { emptyAdminWorld, installAdmin } from "./admin";
import { createFakeAuth, type FakeAuthImpl } from "./auth";
import { installChildren } from "./children";
import { installChildrenCreate } from "./children-create";
import { installClubs } from "./clubs";
import { installCoach } from "./coach";
import { installEmergency } from "./emergency";
import { createRouteTable, fail, type Reply, type RouteTable } from "./engine";
import { installFamilyEvents } from "./family-events";
import { installFeesAdmin } from "./fees-admin";
import { installFeesGuardian } from "./fees-guardian";
import { installInvites } from "./invites";
import { installLeagues } from "./leagues";
import { installNeedsYou } from "./needs-you";
import { installNotices } from "./notices";
import { installPush } from "./push";
import { createSeasonsFake, installSeasons, type SeasonsFake } from "./seasons";
import { installStaff } from "./staff";
import { installStart } from "./start";

// 012: `chatOn(api, init)` wraps any fake the way `schedules.ts` does (it answers the chat routes and passes the rest on).
export { type ChatApi, chatOn, navyChat } from "./chat";

const AREAS: Array<(t: RouteTable) => void> = [
  installAccount,
  installAdmin,
  installChildren,
  installChildrenCreate,
  installClubs,
  installCoach,
  installEmergency,
  installFamilyEvents,
  installFeesAdmin,
  installFeesGuardian,
  installInvites,
  installLeagues,
  installNeedsYou,
  installNotices,
  installPush,
  installSeasons,
  installStaff,
  installStart,
];

export interface FakeApiImpl extends FakeApi {
  readonly auth: FakeAuthImpl;
  /** 004: test controls and the request log of the seasons area (`fake-api/seasons.ts`). */
  readonly seasons: SeasonsFake;
  /** The `fetch` the client uses. */
  handle(
    input: unknown,
    init?: { method?: string; body?: unknown; headers?: unknown },
  ): Promise<unknown>;
  /** Requests started and not yet answered. */
  readonly inFlight: number;
}

const PROFILE_FREE = new Set(["GET /v1/me", "POST /v1/me/profile", "POST /v1/me/age-declined"]);

export function createFakeApi(): FakeApiImpl {
  const table = createRouteTable();
  for (const install of AREAS) install(table);

  const world: FakeWorld = {
    me: aliceMe as MeResponse,
    children: [] as ChildDetail[],
    activity: {} as Record<string, ActivityItem[]>,
    notices: [] as NoticeItem[],
    lookups: {},
    admin: emptyAdminWorld(),
  };
  const calls: FakeCall[] = [];
  const failures: Array<{
    method: HttpMethod;
    path: string | RegExp;
    failure: FakeFailure;
    left: number;
  }> = [];
  const auth = createFakeAuth();
  const seasons = createSeasonsFake(world);
  let offline = false;
  let inFlight = 0;

  const stripQuery = (p: string) => p.split("?")[0] as string;
  const matches = (path: string, want: string | RegExp) =>
    typeof want === "string"
      ? path === want || stripQuery(path) === want
      : want.test(path) || want.test(stripQuery(path));

  const api: FakeApiImpl = {
    get calls() {
      return calls;
    },
    callsTo: (method, path) => calls.filter((c) => c.method === method && matches(c.path, path)),
    seed(next) {
      Object.assign(world, next);
    },
    fail(method, path, failure, times = 1) {
      failures.push({ method, path, failure, left: times });
    },
    setOffline(value) {
      offline = value;
    },
    auth,
    seasons,
    get inFlight() {
      return inFlight;
    },
    async handle(input, init = {}) {
      const method = (init.method ?? "GET").toUpperCase() as HttpMethod;
      const url = new URL(String(input));
      const path = `${url.pathname}${url.search}`;
      const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
      inFlight += 1;
      try {
        // Let callers observe the in-flight state; keeps the fake async like a network.
        await Promise.resolve();
        if (offline) throw new TypeError("Network request failed");
        calls.push({ method, path, ...(body !== undefined ? { body } : null) });

        const hit = failures.find(
          (f) => f.left > 0 && f.method === method && matches(path, f.path),
        );
        if (hit) {
          hit.left -= 1;
          if (hit.failure === "network") throw new TypeError("Network request failed");
          // A raised `edit_conflict` on a season path carries what the real API sends: the whole season as it is.
          // On the two staff removals (007) it carries who changed the person's roles or teams and when, and no `current`.
          const conflict =
            hit.failure.code !== "edit_conflict"
              ? undefined
              : /\/remove-from-staff$/.test(url.pathname)
                ? {
                    changedBy: { name: "Marcus Reyes", isMe: false },
                    changedAt: new Date(Date.now()).toISOString(),
                  }
                : seasons.conflictFor(url.pathname);
          return reply({
            status: hit.failure.status,
            body: {
              error: {
                code: hit.failure.code,
                message: "fake",
                ...(hit.failure.fields ? { fields: hit.failure.fields } : null),
                ...(conflict ? { conflict } : null),
              },
            },
          });
        }

        if (!auth.signedIn) return reply(fail(401, "unauthenticated"));
        const key = `${method} ${url.pathname}`;
        if (!world.me.profile && !PROFILE_FREE.has(key))
          return reply(fail(409, "profile_required"));
        const found = table.match(method, url.pathname);
        if (!found) return reply(fail(404, "not_found"));
        const injected = seasons.intercept(method, url.pathname, body);
        if (injected === "network") throw new TypeError("Network request failed");
        if (injected) return reply(injected);
        const answer = found.handler({
          world,
          params: found.params,
          query: url.searchParams,
          body,
          auth,
        });
        // The write committed, but the client never hears (the retry-with-the-same-id test).
        if (seasons.dropAfterCommit(method, url.pathname))
          throw new TypeError("Network request failed");
        return reply(answer);
      } finally {
        inFlight -= 1;
      }
    },
  };
  return api;
}

function reply({ status, body }: Reply) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  };
}
