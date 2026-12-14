import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../context.js";
import type { AppDeps } from "../deps.js";
import { parseJson } from "../middleware/errors.js";
import { FakeStripeGateway } from "../payments/fake-gateway.js";
import { accountsWebhook, paymentsWebhook } from "../payments/webhooks.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT_ID = /^acct_[A-Za-z0-9]+$/;
const FAKE_NEXT_PATHS = new Set(["/stripe/return", "/stripe/refresh"]);

/**
 * Stripe's side of 013 (contracts/api.md §1.3), mounted on the root app, outside `/v1`: no session, no rate limit,
 * no profile gate. The webhooks authenticate by signature; the return and refresh pages are redirects to the app
 * that echo nothing but two validated UUIDs; the `/stripe/fake/*` routes exist only in `STRIPE_MODE=fake` outside
 * production.
 */
export function stripeRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { config } = deps;

  app.post("/stripe/webhooks/payments", paymentsWebhook(deps));
  app.post("/stripe/webhooks/accounts", accountsWebhook(deps));

  const back = (result: "done" | "refresh") => (c: Context<AppEnv>) => {
    const o = c.req.query("o");
    const s = c.req.query("s");
    if (o === undefined || s === undefined || !UUID.test(o) || !UUID.test(s))
      return c.text("Not Found", 404);
    c.header("Cache-Control", "no-store");
    return c.redirect(`${config.appScheme}://stripe-return?o=${o}&s=${s}&r=${result}`, 302);
  };
  app.get("/stripe/return", back("done"));
  app.get("/stripe/refresh", back("refresh"));

  const fake = deps.payments;
  if (
    config.stripeMode === "fake" &&
    config.nodeEnv !== "production" &&
    fake instanceof FakeStripeGateway
  ) {
    const returnOrigin = new URL(config.stripeReturnBaseUrl).origin;
    const notFound = (c: Context<AppEnv>) => c.text("Not Found", 404);

    app.get("/stripe/fake/onboard", async (c) => {
      const a = c.req.query("a");
      const next = c.req.query("next");
      if (a === undefined || next === undefined || !ACCOUNT_ID.test(a) || !URL.canParse(next))
        return notFound(c);
      // Compare the parsed origin, never a string prefix (L4).
      const target = new URL(next);
      if (target.origin !== returnOrigin || !FAKE_NEXT_PATHS.has(target.pathname))
        return notFound(c);
      if (!(await fake.completeOnboarding(a))) return notFound(c);
      c.header("Cache-Control", "no-store");
      return c.redirect(target.toString(), 302);
    });

    app.post("/stripe/fake/pay", async (c) => {
      const { clientSecret } = await parseJson(c, z.object({ clientSecret: z.string().min(1) }));
      const piId = fake.intentIdOfSecret(clientSecret);
      if (piId === null) return notFound(c);
      await fake.succeed(piId);
      return c.json({ ok: true });
    });

    app.post("/stripe/fake/refund", async (c) => {
      const body = await parseJson(
        c,
        z.object({ paymentIntentId: z.string().min(1), amountCents: z.number().int().min(1) }),
      );
      if (!fake.hasIntent(body.paymentIntentId)) return notFound(c);
      await fake.refund(body.paymentIntentId, body.amountCents);
      return c.json({ ok: true });
    });
  }

  return app;
}
