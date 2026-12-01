import { MfaEnrollRequest, MfaVerifyRequest } from "@sm/contracts";
import type { Context } from "hono";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import type { AppDeps } from "../deps.js";
import { createMfaService, type MfaCaller } from "../mfa/service.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";
import { MFA_ENROLL_RULES, rateLimit } from "../middleware/rate-limit.js";

/**
 * contracts/api.md "MFA". Bodies and responses of these routes hold codes, credentials and session tokens:
 * nothing here logs them, and the access log keeps to its allowlist (FR-025).
 */
export function mfaRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const mfa = createMfaService(deps);
  const enrollLimit = rateLimit(deps.limiter, "mfa-enroll", MFA_ENROLL_RULES);

  function caller(c: Context<AppEnv>): MfaCaller {
    const m = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    if (!m) throw ApiProblem.of("unauthenticated");
    return { claims: c.get("claims"), requestId: c.get("requestId"), token: m[1] as string };
  }

  app.get("/mfa", async (c) => c.json(await mfa.status(caller(c))));

  app.post("/mfa/enroll", enrollLimit, async (c) => {
    const { kind } = await parseJson(c, MfaEnrollRequest);
    return c.json(await mfa.enroll(caller(c), kind));
  });

  app.post("/mfa/challenge", async (c) => c.json(await mfa.challenge(caller(c))));

  app.post("/mfa/verify", async (c) => {
    // Exactly one of `passkey` / `code`: the schema's union would drop the extra key rather than refuse it.
    const raw: unknown = await c.req.json().catch(() => {
      throw ApiProblem.of("bad_request");
    });
    if (typeof raw === "object" && raw !== null && "code" in raw && "passkey" in raw)
      throw ApiProblem.of("validation_failed", { fields: { _: "invalid_union" } });
    const body = parseWith(MfaVerifyRequest, raw);
    return c.json(await mfa.verify(caller(c), body));
  });

  return app;
}
