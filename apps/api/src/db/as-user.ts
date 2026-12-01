import type { VerifiedClaims } from "../auth/verify-jwt.js";
import type { Sql, Tx } from "./pool.js";

export interface UserContext {
  claims: VerifiedClaims;
  requestId: string;
}

/**
 * Runs `fn` in one transaction as the caller (plan "Components and data flow"): role `authenticated`,
 * the verified claims as `request.jwt.claims`, and the request id as `app.request_id`.
 * All three are transaction-local, so a pooled connection never carries them over.
 * RLS and the `authz.*` functions then see the caller exactly as Supabase's own API would.
 */
export async function asUser<T>(
  sql: Sql,
  ctx: UserContext,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const claims = JSON.stringify({
    sub: ctx.claims.sub,
    role: ctx.claims.role,
    aud: "authenticated",
    session_id: ctx.claims.sessionId,
    ...(ctx.claims.aal === undefined ? {} : { aal: ctx.claims.aal }),
  });
  return (await sql.begin(async (tx) => {
    await tx`select set_config('role', 'authenticated', true),
                    set_config('request.jwt.claims', ${claims}, true),
                    set_config('app.request_id', ${ctx.requestId}, true)`;
    return fn(tx);
  })) as T;
}

/** The caller of a request that passed `auth`: `asUser` with the claims and request id from the context. */
export function asCaller<T>(
  sql: Sql,
  c: { get(key: "claims"): VerifiedClaims; get(key: "requestId"): string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return asUser(sql, { claims: c.get("claims"), requestId: c.get("requestId") }, fn);
}
