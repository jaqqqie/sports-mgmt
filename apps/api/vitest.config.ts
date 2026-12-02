import { defineConfig } from "vitest/config";

// `test:unit` runs test/unit (no Docker); `test:integration` runs test/integration against the local stack.
export default defineConfig({
  test: {
    // Integration worlds share one local DB and reset the api_service password: run files one at a time.
    fileParallelism: false,
    // Holds a lock while integration tests use the DB, so `scripts/verify --quick` skips pgTAP (005 retro).
    globalSetup: ["test/integration/global-lock.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
