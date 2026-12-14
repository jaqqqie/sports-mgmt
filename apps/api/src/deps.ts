import type { Logger } from "pino";
import type { AuthAdmin } from "./admin/auth-admin.js";
import type { VerifiedClaims } from "./auth/verify-jwt.js";
import type { Config } from "./config.js";
import type { Sql } from "./db/pool.js";
import type { ChatLive } from "./live/chat-live.js";
import type { RateLimiter } from "./middleware/rate-limit.js";
import type { PaymentsGateway } from "./payments/gateway.js";

/** Everything the app needs from outside. The tests and `index.ts` build their own (plan: factory with injected deps). */
export interface AppDeps {
  config: Config;
  /** Pool for the role `api_service`. Per-user work goes through `asUser`. */
  sql: Sql;
  verifyJwt: (token: string) => Promise<VerifiedClaims>;
  limiter: RateLimiter;
  authAdmin: AuthAdmin;
  /** Called after a command that created notices committed. A no-op until the dispatcher loop runs. */
  kickDispatcher: () => void;
  /** Where the access log and dispatcher log lines go (one JSON line per call). */
  logWrite: (line: string) => void;
  logger: Logger;
  /** This process's live chat sockets (ADR 0018). Tests that don't open a socket pass a no-op. */
  chatLive: ChatLive;
  /** null when STRIPE_MODE=off (ADR 0024): fees and marks still work, card payments aren't offered. */
  payments: PaymentsGateway | null;
}
