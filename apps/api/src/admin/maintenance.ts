import type { AppDeps } from "../deps.js";

const EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily housekeeping: expired chat presence rows (`app.chat_viewer_sweep`). In-process loop beside `sweep.ts`; the
 * timer never keeps the process alive. A failure logs the fact only (no database message).
 */
export function startMaintenance(deps: Pick<AppDeps, "sql" | "logger">): void {
  const { sql, logger } = deps;
  let running = false;
  async function pass(): Promise<void> {
    if (running) return;
    running = true;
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
