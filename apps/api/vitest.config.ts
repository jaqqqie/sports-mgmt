import { defineConfig } from "vitest/config";

// `test:unit` runs test/unit (no Docker); `test:integration` runs test/integration against the local stack.
export default defineConfig({
  test: {
    // Integration worlds share one local DB and reset the api_service password: run files one at a time.
    fileParallelism: false,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
