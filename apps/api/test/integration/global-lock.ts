/**
 * Vitest global setup: while an integration run uses the shared local DB, hold a lock file so `scripts/db` and
 * `scripts/verify --quick` leave the DB alone (005 retro). It first waits for whoever holds the DB (scripts/lib/db-lock.sh),
 * and refuses to start beside another integration run: both would set the `api_service` password. Unit runs (no
 * `test/integration` in the arguments) take no lock.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const cache = (name: string) =>
  fileURLToPath(new URL(`../../../../node_modules/.cache/${name}`, import.meta.url));
const LOCK = cache("verify-integration.pid");
const DB_LOCK = cache("verify-db.pid");
const WAIT_MS = 600_000;

/** The live process that holds a lock file, or null. */
function holder(file: string): number | null {
  try {
    const pid = Number(readFileSync(file, "utf8"));
    if (!Number.isInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

export default async function setup(): Promise<(() => void) | undefined> {
  if (!process.argv.some((a) => a.includes("test/integration"))) return undefined;
  const other = holder(LOCK);
  if (other !== null && other !== process.pid)
    throw new Error(`another integration run (process ${other}) is using the local database`);
  mkdirSync(dirname(LOCK), { recursive: true });
  writeFileSync(LOCK, String(process.pid));
  const release = () => {
    try {
      if (readFileSync(LOCK, "utf8") === String(process.pid)) rmSync(LOCK);
    } catch {
      // already gone
    }
  };
  const until = Date.now() + WAIT_MS;
  for (let pid = holder(DB_LOCK), said = false; pid !== null; pid = holder(DB_LOCK)) {
    if (!said) console.error(`waiting for process ${pid}, which is using the local database`);
    said = true;
    if (Date.now() > until) {
      release();
      throw new Error(`the local database is still in use by process ${pid}`);
    }
    await sleep(1000);
  }
  return release;
}
