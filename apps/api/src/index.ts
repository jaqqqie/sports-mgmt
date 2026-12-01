import { serve } from "@hono/node-server";
import { createRemoteJWKSet } from "jose";
import { createAuthAdmin } from "./admin/auth-admin.js";
import { startMaintenance } from "./admin/maintenance.js";
import { createSweep } from "./admin/sweep.js";
import { createApp } from "./app.js";
import { createJwtVerifier } from "./auth/verify-jwt.js";
import { ConfigError, loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { createLogger } from "./middleware/logging.js";
import { createRateLimiter } from "./middleware/rate-limit.js";
import { createDispatcher } from "./push/dispatcher.js";
import { ExpoPushSender } from "./push/expo-sender.js";
import { FakePushSender } from "./push/fake-sender.js";

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig(process.env);
} catch (err) {
  // ConfigError messages name variables only, never values.
  console.error(err instanceof ConfigError ? err.message : "Invalid configuration");
  process.exit(1);
}

const logWrite = (line: string): void => {
  process.stdout.write(line.endsWith("\n") ? line : `${line}\n`);
};
const logger = createLogger({ write: logWrite }, config.logLevel);

const issuer = `${config.supabaseUrl}/auth/v1`;
const verifyJwt = config.supabaseJwtSecret
  ? // Local HS256 fallback; loadConfig refuses it in production.
    createJwtVerifier({
      issuer,
      getKey: new TextEncoder().encode(config.supabaseJwtSecret),
      algorithms: ["HS256"],
    })
  : createJwtVerifier({
      issuer,
      getKey: createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)),
    });

const sql = createPool(config.databaseUrl);
const sender =
  config.pushSender === "fake"
    ? new FakePushSender()
    : new ExpoPushSender({ accessToken: config.expoAccessToken });
const dispatcher = createDispatcher({
  sql,
  sender,
  title: config.appDisplayName,
  log: logger,
});

const authAdmin = createAuthAdmin({
  supabaseUrl: config.supabaseUrl,
  secretKey: config.supabaseSecretKey,
});
const sweep = createSweep({ sql, authAdmin, log: logger });

const app = createApp({
  config,
  sql,
  verifyJwt,
  limiter: createRateLimiter(),
  authAdmin,
  kickDispatcher: () => dispatcher.kick(),
  logWrite,
  logger,
});

const server = serve({ fetch: app.fetch, port: config.port });
dispatcher.start();
sweep.start();
startMaintenance({ sql, logger });
logger.info({ port: config.port }, "api listening");

async function shutdown(): Promise<void> {
  server.close();
  sweep.stop();
  await dispatcher.stop();
  await sql.end({ timeout: 5 });
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
