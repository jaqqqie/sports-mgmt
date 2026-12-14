/**
 * 013 (T027): puts an `installX(t: RouteTable)` area on a fake API without touching `fake-api/index.ts` (Mobile-B adds the two fee installers to its
 * `AREAS` list at T100; until then, and after, the wrapper answers the fee paths first and hands every other request to the base fake).
 * It keeps the world the installer's handlers read (`shadow`: the seed passed in, kept in step with `api.seed`), and its own failure list, because the
 * base fake's `api.fail` is not consulted for a request the wrapper answers (`registrations.ts` does the same). `api.fail` and `api.setOffline` still work.
 */
import type { FakeApi, FakeCall, FakeWorld } from "../_helpers";
import { createRouteTable, type Reply, type RouteTable } from "./engine";

type Failure = Parameters<FakeApi["fail"]>[2];
type Impl = FakeApi & {
  handle(
    input: unknown,
    init?: { method?: string; body?: unknown; headers?: unknown },
  ): Promise<unknown>;
  auth: FakeApi["auth"];
};

const reply = ({ status, body }: Reply) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (body === undefined ? "" : JSON.stringify(body)),
});

export function wrapWithRoutes(
  api: FakeApi,
  world: Partial<FakeWorld>,
  install: (t: RouteTable) => void,
  extra: Record<string, unknown> = {},
): FakeWorld {
  const base = api as Impl;
  const shadow = { ...world, ...extra } as FakeWorld;
  const table = createRouteTable();
  install(table);
  const failures: { method: string; path: string | RegExp; failure: Failure; left: number }[] = [];
  let offline = false;

  const innerSeed = base.seed.bind(base);
  base.seed = (next) => {
    Object.assign(shadow, next);
    innerSeed(next);
  };
  const innerFail = base.fail.bind(base);
  base.fail = (method, path, failure, times = 1) => {
    failures.push({ method, path, failure, left: times });
    innerFail(method, path, failure, times);
  };
  const innerOffline = base.setOffline.bind(base);
  base.setOffline = (value) => {
    offline = value;
    innerOffline(value);
  };
  const matches = (full: string, want: string | RegExp) => {
    const bare = full.split("?")[0] as string;
    return typeof want === "string"
      ? full === want || bare === want
      : want.test(full) || want.test(bare);
  };

  const inner = base.handle.bind(base);
  base.handle = async (input, init = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    const url = new URL(String(input));
    const found = table.match(method, url.pathname);
    if (!found) return inner(input, init);
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    await Promise.resolve();
    if (offline) throw new TypeError("Network request failed");
    (base.calls as FakeCall[]).push({
      method: method as FakeCall["method"],
      path: `${url.pathname}${url.search}`,
      ...(body !== undefined ? { body } : null),
    });
    const hit = failures.find(
      (f) => f.left > 0 && f.method === method && matches(`${url.pathname}${url.search}`, f.path),
    );
    if (hit) {
      hit.left -= 1;
      if (hit.failure === "network") throw new TypeError("Network request failed");
      const { status, code, fields } = hit.failure;
      return reply({
        status,
        body: { error: { code, message: "fake", ...(fields ? { fields } : null) } },
      });
    }
    if (!base.auth.signedIn)
      return reply({ status: 401, body: { error: { code: "unauthenticated", message: "fake" } } });
    return reply(
      found.handler({
        world: shadow,
        params: found.params,
        query: url.searchParams,
        body,
        auth: base.auth as never,
      }),
    );
  };
  return shadow;
}
