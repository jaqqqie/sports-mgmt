import { serve, type WebSocketServerLike } from "@hono/node-server";
import { CHAT_LIVE_MESSAGE_MAX_BYTES } from "@sm/contracts";
import { createRemoteJWKSet } from "jose";
import { WebSocketServer } from "ws";
import { createAuthAdmin } from "./admin/auth-admin.js";
import { startMaintenance } from "./admin/maintenance.js";
import { createSweep } from "./admin/sweep.js";
import { createApp } from "./app.js";
import { createJwtVerifier } from "./auth/verify-jwt.js";
import { ConfigError, loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { createChatLive } from "./live/chat-live.js";
import { createChatListener } from "./live/listener.js";
import { createLogger } from "./middleware/logging.js";
import { createRateLimiter } from "./middleware/rate-limit.js";
import { FakeStripeGateway } from "./payments/fake-gateway.js";
import type { PaymentsGateway } from "./payments/gateway.js";
import { StripeGateway } from "./payments/stripe-gateway.js";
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

const chatLive = createChatLive({
  sql,
  log: logger,
  isListening: () => chatListener.isListening(),
});
const chatListener = createChatListener({
  databaseListenUrl: config.databaseListenUrl,
  live: chatLive,
  log: logger,
});

// ADR 0024: `off` has no gateway (fees and marks still work), `fake` is in memory, `stripe` is the real thing.
// loadConfig has already refused a `stripe` mode without its four settings and `fake` in production.
let payments: PaymentsGateway | null = null;
let fakePayments: FakeStripeGateway | null = null;
if (config.stripeMode === "fake") {
  fakePayments = new FakeStripeGateway({
    publishableKey: config.stripePublishableKey as string,
    paymentsSecret: config.stripeWebhookSecret as string,
    accountsSecret: config.stripeAccountsWebhookSecret as string,
    returnBaseUrl: config.stripeReturnBaseUrl,
  });
  payments = fakePayments;
} else if (config.stripeMode === "stripe") {
  payments = new StripeGateway({
    secretKey: config.stripeSecretKey as string,
    publishableKey: config.stripePublishableKey as string,
    webhookSecret: config.stripeWebhookSecret as string,
    accountsWebhookSecret: config.stripeAccountsWebhookSecret as string,
  });
}

const app = createApp({
  config,
  sql,
  verifyJwt,
  limiter: createRateLimiter(),
  authAdmin,
  kickDispatcher: () => dispatcher.kick(),
  logWrite,
  logger,
  chatLive,
  payments,
});
// The fake delivers its signed events to this process's own webhook routes.
fakePayments?.attach((req) => app.fetch(req));

// ws's `options.noServer` is `boolean | undefined`; node-server's structural type wants `boolean` (works at runtime, spike F5).
const wss = new WebSocketServer({ noServer: true, maxPayload: CHAT_LIVE_MESSAGE_MAX_BYTES });
const server = serve({
  fetch: app.fetch,
  port: config.port,
  websocket: { server: wss as unknown as WebSocketServerLike },
});
dispatcher.start();
void chatListener.start();
sweep.start();
startMaintenance({ sql, logger });
logger.info({ port: config.port }, "api listening");

async function shutdown(): Promise<void> {
  server.close();
  await chatLive.stop();
  await chatListener.stop();
  wss.close();
  sweep.stop();
  await dispatcher.stop();
  await sql.end({ timeout: 5 });
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
