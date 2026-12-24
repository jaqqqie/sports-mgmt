import {
  ConnectStripeRequest,
  MarkPaidRequest,
  OrgIdParams,
  PaymentParams,
  SeasonParams,
  SetFeeRequest,
  StartPaymentParams,
  StartPaymentRequest,
  type StartPaymentResponse,
  type StripeState,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asService } from "../db/as-service.js";
import { asCaller } from "../db/as-user.js";
import { requirePermission } from "../db/queries/authz.js";
import {
  beginCardPayment,
  markFeePaid,
  orgStripeConnection,
  recordCardPayment,
  recordOrgStripeAccount,
  registrationPayment,
  requireOrgApproved,
  seasonFees,
  seasonPayments,
  setSeasonFee,
  storeStripeAccountState,
  undoFeeMark,
} from "../db/queries/fees.js";
import { requireSeasonInOrg } from "../db/queries/seasons.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";
import type { PaymentsGateway } from "../payments/gateway.js";
import { withFeeConflict } from "./withConflict.js";

/**
 * 013 fees (contracts/api.md §1.1 and §1.2). The guardian's pay-start runs as the caller in one transaction; every
 * admin route opens with the permission gate (`fees.read` for reads, `fees.manage` for writes: not held -> 404),
 * then the season in the path, then a definer read or command. No route reads a fee table under RLS.
 * Stripe is called only through `deps.payments`; Connect and sync make their Stripe calls outside any transaction.
 */
export function feesRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /** `payments === null` is `STRIPE_MODE=off`: card payments aren't offered. */
  const needPayments = (): PaymentsGateway => {
    if (deps.payments === null || deps.config.stripeMode === "off")
      throw ApiProblem.of("card_payments_unavailable");
    return deps.payments;
  };
  /** A gateway error says nothing to the caller: no message, no Stripe text (FR-012, SC-003). */
  const viaProvider = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch {
      throw ApiProblem.of("payment_provider_failed");
    }
  };

  // --- Guardian: start a card payment ------------------------------------------------------------------------

  app.post("/children/:childId/registrations/:registrationId/payments", async (c) => {
    const { childId, registrationId } = parseWith(StartPaymentParams, c.req.param());
    const { attemptId } = await parseJson(c, StartPaymentRequest);
    const payments = needPayments();
    const out = await asCaller(deps.sql, c, async (tx) => {
      const begun = await beginCardPayment(tx, attemptId, childId, registrationId);
      let clientSecret: string;
      if (begun.outcome === "new") {
        const pi = await viaProvider(() =>
          payments.createPaymentIntent({
            accountId: begun.accountId,
            amountCents: begun.amountCents,
            description: begun.description,
            paymentRef: attemptId,
            idempotencyKey: `sm-pi-${attemptId}`,
          }),
        );
        await recordCardPayment(
          tx,
          attemptId,
          registrationId,
          begun.accountId,
          pi.id,
          begun.amountCents,
        );
        clientSecret = pi.clientSecret;
      } else {
        const piId = begun.paymentIntentId;
        if (piId === null) throw ApiProblem.of("payment_provider_failed");
        clientSecret = (
          await viaProvider(() => payments.retrievePaymentIntent(begun.accountId, piId))
        ).clientSecret;
      }
      const body: StartPaymentResponse = {
        attemptId,
        amountCents: begun.amountCents,
        stripe: {
          publishableKey: payments.publishableKey,
          accountId: begun.accountId,
          paymentIntentClientSecret: clientSecret,
          merchantDisplayName: begun.orgName,
        },
      };
      return { body, created: begun.outcome === "new" };
    });
    return c.json(out.body, out.created ? 201 : 200);
  });

  // --- Admin: the season's fee, payments and marks -----------------------------------------------------------

  const base = "/admin/orgs/:orgId/seasons/:seasonId";

  app.get(`${base}/fees`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "fees.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        return seasonFees(tx, orgId, seasonId, deps.payments !== null);
      }),
    );
  });

  app.post(`${base}/fees/amount`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const body = await parseJson(c, SetFeeRequest);
    return c.json(
      await withFeeConflict(deps, c, { orgId, seasonId }, async (tx) => {
        await requirePermission(tx, orgId, "fees.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await setSeasonFee(tx, orgId, seasonId, body.expectedVersion, body.amountCents);
        return seasonFees(tx, orgId, seasonId, deps.payments !== null);
      }),
    );
  });

  app.get(`${base}/payments`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "fees.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        return seasonPayments(tx, orgId, seasonId);
      }),
    );
  });

  app.get(`${base}/payments/:registrationId`, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(PaymentParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "fees.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        return registrationPayment(tx, orgId, seasonId, registrationId);
      }),
    );
  });

  app.post(`${base}/payments/:registrationId/mark`, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(PaymentParams, c.req.param());
    const body = await parseJson(c, MarkPaidRequest);
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "fees.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await markFeePaid(tx, orgId, seasonId, registrationId, body.method, body.note);
        return registrationPayment(tx, orgId, seasonId, registrationId);
      }),
    );
  });

  app.post(`${base}/payments/:registrationId/undo-mark`, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(PaymentParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "fees.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await undoFeeMark(tx, orgId, seasonId, registrationId);
        return registrationPayment(tx, orgId, seasonId, registrationId);
      }),
    );
  });

  // --- Admin: connect Stripe ---------------------------------------------------------------------------------

  app.post("/admin/orgs/:orgId/stripe/connect", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const { seasonId } = await parseJson(c, ConnectStripeRequest);
    // Transaction 1: the gate, the season, the stored account and the org's name.
    const first = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "fees.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireOrgApproved(tx, orgId);
      const orgs = await tx<{ name: string }[]>`
        select o.name from app.organization o where o.id = ${orgId}::uuid`;
      return { connection: await orgStripeConnection(tx, orgId), orgName: orgs[0]?.name ?? "" };
    });
    const payments = needPayments();
    let accountId = first.connection?.accountId ?? null;
    if (first.connection === null || first.connection.cardPaymentsStatus === "closed") {
      // First connection, or Stripe closed or rejected the old account (M11): make a new one.
      const idempotencyKey =
        first.connection === null
          ? `sm-acct-${orgId}`
          : `sm-acct-${orgId}-after-${first.connection.accountId}`;
      const created = await viaProvider(() =>
        payments.createAccount({ orgId, orgName: first.orgName, idempotencyKey }),
      );
      // Transaction 2: record it. Two racing taps keep the first account.
      accountId = await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "fees.manage");
        return recordOrgStripeAccount(tx, orgId, created.accountId);
      });
      if (accountId !== created.accountId)
        deps.logger.warn({ orgId, storedAccountId: accountId }, "stripe_account_race");
    }
    const stored = accountId as string;
    const returnBase = deps.config.stripeReturnBaseUrl;
    const q = `o=${orgId}&s=${seasonId}`;
    const link = await viaProvider(() =>
      payments.createAccountLink(
        stored,
        `${returnBase}/stripe/return?${q}`,
        `${returnBase}/stripe/refresh?${q}`,
      ),
    );
    return c.json({ url: link.url });
  });

  app.post("/admin/orgs/:orgId/stripe/sync", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const connection = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "fees.manage");
      return orgStripeConnection(tx, orgId);
    });
    const payments = needPayments();
    if (connection === null) return c.json({ stripe: "not_connected" satisfies StripeState });
    const state = await viaProvider(() => payments.retrieveAccount(connection.accountId));
    // M2: the write comes from `api_service`, with the values the gateway just returned.
    await asService(deps.sql, c.get("requestId"), (tx) =>
      storeStripeAccountState(
        tx,
        connection.accountId,
        state.cardPaymentsStatus,
        state.detailsSubmitted,
      ),
    );
    // The answer is the database's own rule (`app.org_stripe_state`), read again after the write.
    const after = await asCaller(deps.sql, c, (tx) => orgStripeConnection(tx, orgId));
    return c.json({ stripe: after?.state ?? ("not_connected" satisfies StripeState) });
  });

  return app;
}
