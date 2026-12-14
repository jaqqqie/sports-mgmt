import type { Context } from "hono";
import type Stripe from "stripe";
import type { AppEnv } from "../context.js";
import { vars } from "../context.js";
import { asService } from "../db/as-service.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem } from "../middleware/errors.js";
import {
  type AccountsEvent,
  type PaymentSnapshot,
  type PaymentsEvent,
  type PaymentsGateway,
  WebhookSignatureError,
} from "./gateway.js";

/** research R14: the largest webhook body we read. */
export const WEBHOOK_MAX_BYTES = 256 * 1024;

/** research S4(a): the connected-account events we act on; any other type is recorded as ignored. */
export const PAYMENT_EVENT_TYPES: ReadonlySet<string> = new Set([
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "charge.refunded",
  "refund.updated",
  "refund.failed",
]);

/** research S4(b): the thin account events we act on. */
export const ACCOUNT_EVENT_TYPES: ReadonlySet<string> = new Set([
  "v2.core.account[configuration.merchant].capability_status_updated",
  "v2.core.account[requirements].updated",
  "v2.core.account.updated",
  "v2.core.account.closed",
]);

/**
 * The PaymentIntent an event is about (R14 step 3): `data.object.id` for `payment_intent.*`,
 * `data.object.payment_intent` for `charge.*` and `refund.*`. A charge's own id is never taken for it.
 */
export function paymentIntentIdOfEvent(type: string, object: unknown): string | null {
  if (typeof object !== "object" || object === null) return null;
  const o = object as Record<string, unknown>;
  if (type.startsWith("payment_intent.")) return typeof o.id === "string" ? o.id : null;
  if (type.startsWith("charge.") || type.startsWith("refund."))
    return typeof o.payment_intent === "string" ? o.payment_intent : null;
  return null;
}

/** The account a thin event is about: its `related_object.id`. */
export function relatedAccountId(event: object): string | null {
  const related = (event as { related_object?: { id?: unknown } | null }).related_object;
  const id = related?.id;
  return typeof id === "string" ? id : null;
}

type PaymentIntentLike = Pick<Stripe.PaymentIntent, "status" | "amount" | "currency"> & {
  latest_charge?: Stripe.PaymentIntent["latest_charge"] | undefined;
};
type RefundLike = Pick<Stripe.Refund, "id" | "amount" | "status" | "created">;

/** contracts/api.md §2.2, built from the re-fetched PaymentIntent (`latest_charge` expanded) and its refunds. */
export function buildPaymentSnapshot(
  pi: PaymentIntentLike,
  refunds: RefundLike[],
): PaymentSnapshot {
  const charge =
    typeof pi.latest_charge === "object" && pi.latest_charge !== null ? pi.latest_charge : null;
  return {
    status: pi.status,
    amountCents: pi.amount,
    currency: pi.currency,
    amountRefundedCents: charge?.amount_refunded ?? 0,
    chargeCreatedAt: charge ? new Date(charge.created * 1000).toISOString() : null,
    refunds: refunds
      .filter((r) => r.status === "succeeded")
      .sort((a, b) => a.created - b.created)
      .map((r) => ({
        id: r.id,
        amountCents: r.amount,
        at: new Date(r.created * 1000).toISOString(),
      })),
  };
}

/** Reads at most `max` bytes; null when the body is longer. Never reads the rest into memory. */
async function readLimited(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (req.body === null) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The Stripe re-fetch failed: roll the transaction back and answer 503 so that Stripe retries (M3). */
class StripeFetchFailed extends Error {}

function outcomeLogger(deps: AppDeps, stripeEventId: string, type: string) {
  return (outcome: string): void => {
    // Event id, type and outcome only: never the body, the signature, a note or an amount.
    deps.logger.info({ stripeEventId, type, outcome }, "stripe webhook");
  };
}

type Handler = (c: Context<AppEnv>) => Promise<Response>;

function guarded(
  deps: AppDeps,
  verify: (
    gateway: PaymentsGateway,
    raw: string,
    sig: string | undefined,
  ) => PaymentsEvent | AccountsEvent,
  run: (gateway: PaymentsGateway, c: Context<AppEnv>, event: never) => Promise<Response>,
): Handler {
  return async (c) => {
    const gateway = deps.payments;
    if (deps.config.stripeMode === "off" || !gateway) return c.notFound();
    const raw = await readLimited(c.req.raw, WEBHOOK_MAX_BYTES);
    if (raw === null) return c.text("Payload Too Large", 413);
    let event: PaymentsEvent | AccountsEvent;
    try {
      event = verify(gateway, raw, c.req.header("stripe-signature"));
    } catch (err) {
      // Anything the verifier throws is a refusal; the message could echo the body or the header.
      if (err instanceof WebhookSignatureError || err instanceof Error)
        throw ApiProblem.of("bad_request");
      throw err;
    }
    return run(gateway, c, event as never);
  };
}

/** `POST /stripe/webhooks/payments` (R14). */
export function paymentsWebhook(deps: AppDeps): Handler {
  return guarded(
    deps,
    (g, raw, sig) => g.verifyPaymentsEvent(raw, sig),
    async (gateway, c, event: PaymentsEvent) => {
      const log = outcomeLogger(deps, event.id, event.type);
      const requestId = String(vars(c).get("requestId"));
      if (!PAYMENT_EVENT_TYPES.has(event.type) || event.paymentIntentId === null) {
        await asService(deps.sql, requestId, async (tx) => {
          await tx`select app.stripe_event_ignore(${event.id}, 'payments', ${event.type}, ${event.account}, ${event.paymentIntentId}, 'unhandled_type')`;
        });
        log("ignored");
        return c.json({ received: true });
      }
      const piId = event.paymentIntentId;
      try {
        const outcome = await asService(deps.sql, requestId, async (tx) => {
          const [begun] = await tx<{ outcome: string; stripe_account_id: string | null }[]>`
            select outcome, stripe_account_id
              from app.stripe_payment_begin(${event.id}, ${event.type}, ${event.account}, ${piId})`;
          if (begun?.outcome !== "known" || begun.stripe_account_id === null)
            return begun?.outcome ?? "unknown";
          // The lock is held from here: the later commit always carries the later Stripe state (SC-002).
          let snapshot: PaymentSnapshot;
          try {
            snapshot = await gateway.paymentSnapshot(
              event.account ?? begun.stripe_account_id,
              piId,
            );
          } catch {
            throw new StripeFetchFailed();
          }
          const snapshotJson = JSON.stringify(snapshot);
          const [applied] = await tx<{ r: string }[]>`
            select app.stripe_payment_apply(${event.id}, ${event.type}, ${event.account}, ${piId}, ${snapshotJson}::text::jsonb) as r`;
          return applied?.r ?? "unknown";
        });
        log(outcome);
        if (outcome === "ignored")
          deps.logger.warn(
            { stripeEventId: event.id, type: event.type },
            "stripe_snapshot_mismatch",
          );
        return c.json({ received: true });
      } catch (err) {
        if (!(err instanceof StripeFetchFailed)) throw err;
        log("fetch_failed");
        return c.json({ received: false }, 503);
      }
    },
  );
}

/** `POST /stripe/webhooks/accounts` (R14, thin events). */
export function accountsWebhook(deps: AppDeps): Handler {
  return guarded(
    deps,
    (g, raw, sig) => g.verifyAccountsEvent(raw, sig),
    async (gateway, c, event: AccountsEvent) => {
      const log = outcomeLogger(deps, event.id, event.type);
      const requestId = String(vars(c).get("requestId"));
      if (!ACCOUNT_EVENT_TYPES.has(event.type) || event.accountId === null) {
        await asService(deps.sql, requestId, async (tx) => {
          await tx`select app.stripe_event_ignore(${event.id}, 'accounts', ${event.type}, ${event.accountId}, ${event.accountId}, ${event.accountId === null ? "unknown_account" : "unhandled_type"})`;
        });
        log("ignored");
        return c.json({ received: true });
      }
      const accountId = event.accountId;
      try {
        const outcome = await asService(deps.sql, requestId, async (tx) => {
          const [begun] = await tx<{ r: string }[]>`
            select app.stripe_account_begin(${event.id}, ${event.type}, ${accountId}) as r`;
          if (begun?.r !== "known") return begun?.r ?? "unknown";
          let state: Awaited<ReturnType<PaymentsGateway["retrieveAccount"]>>;
          try {
            state = await gateway.retrieveAccount(accountId);
          } catch {
            throw new StripeFetchFailed();
          }
          const [applied] = await tx<{ r: string }[]>`
            select app.stripe_account_apply(${event.id}, ${event.type}, ${accountId}, ${state.cardPaymentsStatus}, ${state.detailsSubmitted}) as r`;
          return applied?.r ?? "unknown";
        });
        log(outcome);
        return c.json({ received: true });
      } catch (err) {
        if (!(err instanceof StripeFetchFailed)) throw err;
        log("fetch_failed");
        return c.json({ received: false }, 503);
      }
    },
  );
}
