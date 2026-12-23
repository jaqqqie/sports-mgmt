/**
 * 050 (specs/050-places-and-waitlist "Interfaces"): the waitlist endpoints of the fake API, as a wrapper around another fake
 * (as `registrations.ts` wraps the base one). It answers joining, leaving and the club's line; everything else goes through.
 * `refuse` makes the next request matching method and path answer that error (and commit nothing).
 */
import type { SeasonWaitlist, WaitlistRow } from "@sm/contracts";
import type { FakeApi } from "../_helpers";
import { ORG1, SID } from "../seasons-support";
import { DIVS } from "./registrations";

export const W = {
  entry: (n: number) => `ab000000-0000-4000-8000-00000000000${n}`,
  division: DIVS[2].id,
  base: `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/waitlist`,
} as const;

export const lineRow = (n: number, over: Partial<WaitlistRow> = {}): WaitlistRow => ({
  id: W.entry(n),
  version: 1,
  child: { firstName: `Child${n}`, lastName: "Lin" },
  grade: "5",
  ageOnAsOf: 10,
  outsideRange: false,
  joinedAt: `2027-06-0${n}T15:00:00.000Z`,
  joinedBy: "Grace Lin",
  position: n,
  offerUntil: null,
  offerRanOut: false,
  ...over,
});

export const line = (
  rows: WaitlistRow[],
  over: Partial<SeasonWaitlist["divisions"][number]> = {},
  offer = true,
): SeasonWaitlist => ({
  divisions:
    rows.length === 0
      ? []
      : [{ id: W.division, name: "5th", placeLimit: 44, held: 43, free: 1, rows, ...over }],
  can: { offer },
});

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

export function withWaitlist<T extends FakeApi>(api: T, initial: SeasonWaitlist = line([])) {
  const calls: Call[] = [];
  const refusals: { method: string; path: RegExp; status: number; code: string }[] = [];
  const state = { line: initial };
  const impl = api as unknown as {
    handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
  };
  const inner = impl.handle.bind(impl);
  const reply = (status: number, body?: unknown) => ({
    ok: status < 300,
    status,
    json: async () => body,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  });
  impl.handle = async (input, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const url = new URL(String(input));
    const path = `${url.pathname}${url.search}`;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const ours = /waitlist/.test(path);
    const refusal = refusals.findIndex((r) => r.method === method && r.path.test(path));
    if (method !== "GET" && (ours || refusal >= 0)) calls.push({ method, path, body });
    if (refusal >= 0) {
      const [hit] = refusals.splice(refusal, 1) as [(typeof refusals)[number]];
      return reply(hit.status, { error: { code: hit.code, message: "fake" } });
    }
    if (!ours) return inner(input, init);
    if (path === "/v1/registration-links/waitlist")
      return reply(201, { entryId: (body as { id: string }).id });
    if (url.pathname.startsWith("/v1/children/")) return reply(204);
    if (path.endsWith("/waitlist-setting")) {
      // The season detail as it is, with what was sent saved.
      const season = (await inner(String(input).replace(/\/waitlist-setting$/, ""), {})) as {
        json(): Promise<Record<string, unknown>>;
      };
      const { expectedVersion, ...setting } = body as { expectedVersion: number };
      return reply(200, {
        ...(await season.json()),
        waitlist: { ...setting, version: expectedVersion + 1 },
      });
    }
    const rows = () => state.line.divisions.flatMap((d) => d.rows);
    const change = (next: (all: WaitlistRow[]) => WaitlistRow[]) => {
      state.line = {
        ...state.line,
        divisions: state.line.divisions
          .map((d) => ({ ...d, rows: next(d.rows) }))
          .filter((d) => d.rows.length > 0),
      };
    };
    if (method === "POST" && path.endsWith("/waitlist/offers")) {
      const ids = (body as { entries: { id: string }[] }).entries.map((e) => e.id);
      change((all) =>
        all.map((r) =>
          ids.includes(r.id)
            ? { ...r, position: null, offerUntil: "2027-06-20", version: r.version + 1 }
            : r,
        ),
      );
    }
    const back = /\/waitlist\/([^/]+)\/take-back$/.exec(url.pathname);
    if (back)
      change((all) =>
        all.map((r) => (r.id === back[1] ? { ...r, position: 1, offerUntil: null } : r)),
      );
    const gone = /\/waitlist\/([^/]+)$/.exec(url.pathname);
    if (method === "DELETE" && gone && rows().some((r) => r.id === gone[1]))
      change((all) => all.filter((r) => r.id !== gone[1]));
    return reply(200, state.line);
  };
  return Object.assign(api, {
    waitlist: {
      calls,
      state,
      refuse: (method: string, path: RegExp, status: number, code: string) =>
        void refusals.push({ method, path, status, code }),
    },
  });
}
