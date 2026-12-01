import type { MiddlewareHandler } from "hono";
import type { VerifiedClaims } from "../auth/verify-jwt.js";
import { vars } from "../context.js";
import { asUser } from "../db/as-user.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem } from "./errors.js";

/** The only routes open to a signed-in caller with no profile (contracts/api.md "Profile gate"). */
const OPEN_WITHOUT_PROFILE = new Set([
  "GET /v1/me",
  "POST /v1/me/profile",
  "POST /v1/me/age-declined",
]);

export function isOpenWithoutProfile(method: string, path: string): boolean {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return OPEN_WITHOUT_PROFILE.has(`${method} ${clean}`);
}

/**
 * Asks the database, as the caller, two questions: is the session live (`authz.current_auth_user_id()`)
 * and is there a profile (`authz.current_adult_id()`)?
 *   no live session  -> 401 `unauthenticated` (signed out everywhere, data-model §7b.3)
 *   no profile       -> 409 `profile_required`, except on the three routes above
 */
export function profileGate(deps: AppDeps): MiddlewareHandler {
  return async (c, next) => {
    const v = vars(c);
    const rows = await asUser(
      deps.sql,
      { claims: v.get("claims") as VerifiedClaims, requestId: String(v.get("requestId")) },
      (tx) =>
        tx<{ auth_id: string | null; adult_id: string | null }[]>`
          select authz.current_auth_user_id() as auth_id, authz.current_adult_id() as adult_id`,
    );
    const row = rows[0];
    if (!row?.auth_id) throw ApiProblem.of("unauthenticated");
    const hasProfile = row.adult_id !== null && row.adult_id !== undefined;
    v.set("hasProfile", hasProfile);
    if (!hasProfile && !isOpenWithoutProfile(c.req.method, c.req.path)) {
      throw ApiProblem.of("profile_required");
    }
    await next();
  };
}
