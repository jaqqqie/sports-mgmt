/**
 * Request router for the fake API. Areas register `route(method, "/v1/path/:param", handler)`;
 * `index.ts` builds the world, failure injection and the `fetch` the client talks to.
 */
import type { ApiErrorCode } from "@sm/contracts";
import type { FakeWorld, HttpMethod } from "../_helpers";
import type { FakeAuthImpl } from "./auth";

export interface Reply {
  status: number;
  body?: unknown;
}

export interface RequestCtx {
  world: FakeWorld;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  auth: FakeAuthImpl;
}

export type Handler = (ctx: RequestCtx) => Reply;

export const ok = (body: unknown): Reply => ({ status: 200, body });
export const created = (body: unknown): Reply => ({ status: 201, body });
export const noContent = (): Reply => ({ status: 204 });
export function fail(status: number, code: ApiErrorCode, fields?: Record<string, string>): Reply {
  return {
    status,
    body: { error: { code, message: "fake", ...(fields ? { fields } : null) } },
  };
}

interface Route {
  method: HttpMethod;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
}

export interface RouteTable {
  route(method: HttpMethod, path: string, handler: Handler): void;
  /** Mutable world, for handlers that change it between requests (outside a request). */
  readonly routes: readonly Route[];
}

export function createRouteTable(): RouteTable & {
  match(method: string, path: string): { handler: Handler; params: Record<string, string> } | null;
} {
  const routes: Route[] = [];
  return {
    routes,
    route(method, path, handler) {
      const keys: string[] = [];
      const source = path.replace(/:([A-Za-z]+)/g, (_m, key: string) => {
        keys.push(key);
        return "([^/]+)";
      });
      routes.push({ method, pattern: new RegExp(`^${source}$`), keys, handler });
    },
    match(method, path) {
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = r.pattern.exec(path);
        if (m) {
          const params: Record<string, string> = {};
          r.keys.forEach((k, i) => {
            params[k] = decodeURIComponent(m[i + 1] as string);
          });
          return { handler: r.handler, params };
        }
      }
      return null;
    },
  };
}
