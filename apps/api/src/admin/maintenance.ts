import type { AppDeps } from "../deps.js";

const EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily housekeeping for sign-in bookkeeping (data-model §6.3 `app.mfa_cleanup`): MFA checks of gone or old
 * sessions and failures older than 24 h; and expired chat presence rows (`app.chat_viewer_sweep`). In-process loop beside `sweep.ts`; the timer never keeps the process
 * alive. A failure logs the fact only (no database message).
 */
export function startMaintenance(deps: Pick<AppDeps, "sql" | "logger">): void {
  const { sql, logger } = deps;
  let running = false;
  async function pass(): Promise<void> {
    if (running) return;
    running = true;
    try {
      await sql`select app.mfa_cleanup()`;
    } catch {
      logger.error("mfa cleanup failed");
    }
    try {
      await sql`select app.chat_viewer_sweep()`;
    } catch {
      logger.error("chat viewer sweep failed");
    } finally {
      running = false;
    }
  }
  const timer = setInterval(() => void pass(), EVERY_MS);
  timer.unref();
  void pass();
}
