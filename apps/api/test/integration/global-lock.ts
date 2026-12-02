/**
 * Vitest global setup: while an integration run uses the shared local DB, hold a lock file so
 * `scripts/verify --quick` skips pgTAP instead of reading this run's data (005 retro). Unit runs
 * (no `test/integration` in the arguments) take no lock.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const LOCK = fileURLToPath(
  new URL("../../../../node_modules/.cache/verify-integration.pid", import.meta.url),
);

export default function setup(): (() => void) | undefined {
  if (!process.argv.some((a) => a.includes("test/integration"))) return undefined;
  mkdirSync(dirname(LOCK), { recursive: true });
  writeFileSync(LOCK, String(process.pid));
  return () => {
    try {
      if (readFileSync(LOCK, "utf8") === String(process.pid)) rmSync(LOCK);
    } catch {
      // already gone
    }
  };
}
