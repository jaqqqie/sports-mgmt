import type { Logger } from "pino";
import type { Sql } from "../db/pool.js";
import { recordAbandonedSignups } from "../db/queries/me.js";
import type { AuthAdmin, AuthUserDirectory } from "./auth-admin.js";

/** Auth users older than this with no profile are abandoned sign-ups (data-model §7.3). */
export const ABANDONED_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const EVERY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 200;
const MAX_PAGES = 500;

export interface Sweep {
  /** One pass. Returns how many auth users were deleted. */
  runOnce(): Promise<number>;
  start(): void;
  stop(): void;
}

/**
 * The abandoned sign-up sweep (data-model §7.3, Principle II: no addresses we do not use). In-process loop,
 * every 24 h. The Auth Admin API lists candidates (id and age only); the database says which of them have no
 * `app.adult` row (`app.users_without_profile`, which api_service may execute); only those are deleted.
 * Then one `account.abandoned_signups_deleted` system entry holds the count, never an id or an address.
 * Logs carry the count only.
 */
export function createSweep(deps: {
  sql: Sql;
  authAdmin: Pick<AuthAdmin, "deleteUser"> & AuthUserDirectory;
  log: Logger;
  now?: () => number;
}): Sweep {
  const { sql, authAdmin, log } = deps;
  const now = deps.now ?? Date.now;
  let timer: NodeJS.Timeout | undefined;
  let running = false;

  async function withoutProfile(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await sql<{ id: string }[]>`
      select id from app.users_without_profile(${ids}::uuid[]) as id`;
    return rows.map((r) => r.id);
  }

  async function runOnce(): Promise<number> {
    const cutoff = now() - ABANDONED_AFTER_MS;
    let deleted = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const users = await authAdmin.listUsers(page, PAGE_SIZE);
      const old = users.filter((u) => u.createdAt.getTime() <= cutoff).map((u) => u.id);
      // Deleting shifts later pages; the next day's pass picks up whatever this one missed.
      for (const id of await withoutProfile(old)) {
        await authAdmin.deleteUser(id);
        deleted++;
      }
      if (users.length < PAGE_SIZE) break;
    }
    if (deleted > 0) await recordAbandonedSignups(sql, deleted);
    return deleted;
  }

  async function pass(): Promise<void> {
    if (running) return;
    running = true;
    try {
      const count = await runOnce();
      log.info({ count }, "abandoned sign-ups deleted");
    } catch {
      // The message could carry an address (Auth Admin errors): log the fact only.
      log.error("abandoned sign-up sweep failed");
    } finally {
      running = false;
    }
  }

  return {
    runOnce,
    start() {
      if (timer) return;
      timer = setInterval(() => void pass(), EVERY_MS);
      timer.unref();
      void pass();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
    },
  };
}
