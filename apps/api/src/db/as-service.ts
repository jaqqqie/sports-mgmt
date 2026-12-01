import type { Sql, Tx } from "./pool.js";

/**
 * Runs `fn` in one transaction as the pool's own role (`api_service`), with `app.request_id` set so the audit
 * entries it writes carry the request id (data-model §6.3). Only the `app.mfa_*` attestation functions and the
 * dispatcher use this: the role has no table DML, and the caller's claims are never set here.
 */
export async function asService<T>(
  sql: Sql,
  requestId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return (await sql.begin(async (tx) => {
    await tx`select set_config('app.request_id', ${requestId}, true)`;
    return fn(tx);
  })) as T;
}
