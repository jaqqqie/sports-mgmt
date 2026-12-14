import { defineConfig } from "vitest/config";

const base = ["**/node_modules/**", "**/dist/**"];
// `test:unit` runs test/unit (no Docker); `test:integration` runs test/integration against the local stack.
export default defineConfig({
  test: {
    // Integration worlds share one local DB and reset the api_service password: run files one at a time.
    fileParallelism: false,
    // Integration worlds build orgs through the API; at the 5 s default a loaded machine turned 36 passing tests red
    // in one full run (010 retro). Unit tests finish in milliseconds either way.
    testTimeout: 15_000,
    // Holds a lock while integration tests use the DB, so `scripts/verify --quick` skips pgTAP (005 retro).
    globalSetup: ["test/integration/global-lock.ts"],
    exclude: base,
  },
});
