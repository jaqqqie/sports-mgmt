import type { NoticeKind, PushMessage } from "@sm/contracts";
import type { Logger } from "pino";
import type { Sql, Tx } from "../db/pool.js";
import { buildPushMessage } from "./build-message.js";
import type { PushSender } from "./sender.js";

/**
 * Push dispatcher (contracts/push.md "Delivery lifecycle", ADR 0008/0009). Runs inside the API as the
 * database role `api_service` with no user claims. It is safe with several instances: rows are claimed by
 * `app.dispatch_claim` (`for update skip locked`, which also leases the rows for 5 minutes), then the
 * send, then the outcomes are written in one transaction.
 * Consent is decided in the database at claim time (latest consent per phone), so an opt-out stops
 * rows that were queued before it. Logs carry outbox ids, ticket counts and Expo error CODES only.
 */

const BATCH = 100;
const MAX_BATCHES_PER_PASS = 20;
const MAX_ATTEMPTS = 4; // backoff 0 s (first try), 30 s, 2 min, 10 min, then failed
const RECEIPT_AFTER = "15 minutes";
const POLL_MS = 5_000;
const RECEIPT_EVERY_MS = 5 * 60_000;

export interface Dispatcher {
  /** One pass: claim due rows, send, mark, then delete terminal rows older than 24 h. */
  runOnce(): Promise<void>;
  /** One receipt pass: rows `sent` more than 15 minutes ago. */
  runReceiptCheck(): Promise<void>;
  /** Wake the loop after a command that created notices committed. No-op until `start()`. */
  kick(): void;
  start(): void;
  stop(): Promise<void>;
}

interface Claimed {
  outbox_id: string;
  expo_push_token: string;
  notice_id: string | null;
  notice_kind: NoticeKind | null;
  /** 012: set on a chat row (notice_id and notice_kind are then null). */
  chat_post_id: string | null;
  consent_granted: boolean;
  urgent: boolean;
}

export function createDispatcher(deps: {
  sql: Sql;
  sender: PushSender;
  /** The constant title: the app display name. */
  title: string;
  log: Logger;
}): Dispatcher {
  const { sql, sender, title, log } = deps;
  let chain: Promise<unknown> = Promise.resolve();
  let timers: NodeJS.Timeout[] = [];
  let running = false;

  /** Serialises passes inside one process. */
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  }

  /** Transport failure or a retryable ticket error: attempts + 1 and back off, or fail after the last try. */
  async function markRetry(tx: Tx, id: string, code: string): Promise<void> {
    await tx`update app.push_outbox
                set attempts = attempts + 1,
                    last_error_code = ${code},
                    status = (case when attempts + 1 >= ${MAX_ATTEMPTS} then 'failed' else 'pending' end)::app.push_status,
                    next_attempt_at = now() + (case attempts + 1 when 1 then 30 when 2 then 120 else 600 end)
                                              * interval '1 second'
              where id = ${id}`;
  }

  async function markFailed(tx: Tx, id: string, code: string): Promise<void> {
    await tx`update app.push_outbox set status = 'failed'::app.push_status, last_error_code = ${code}
              where id = ${id}`;
  }

  /** The row first, then the registration: the row records why the phone was dropped. */
  async function markUndeliverable(
    tx: Tx,
    id: string,
    code: string,
    extra: { receipt: boolean },
  ): Promise<void> {
    const rows = await tx<{ push_registration_id: string | null }[]>`
      update app.push_outbox
         set status = 'undeliverable'::app.push_status, last_error_code = ${code},
             receipt_checked_at = (case when ${extra.receipt} then now() else receipt_checked_at end)
       where id = ${id}
       returning push_registration_id`;
    const registrationId = rows[0]?.push_registration_id;
    if (registrationId) await tx`delete from app.push_registration where id = ${registrationId}`;
  }

  /**
   * The claim has already committed (it leased the rows for 5 minutes), so the send happens with no open
   * transaction, and a crash after a send retries after the lease instead of sending twice at once.
   */
  function subjectOf(row: Claimed) {
    if (row.chat_post_id !== null) return { kind: "chat" as const, chatPostId: row.chat_post_id };
    if (row.notice_id === null || row.notice_kind === null)
      throw new Error("claimed row has no subject");
    return {
      kind: "notice" as const,
      noticeId: row.notice_id,
      noticeKind: row.notice_kind,
      urgent: row.urgent,
    };
  }

  async function sendBatch(claimed: Claimed[]): Promise<void> {
    const toSend: { row: Claimed; message: PushMessage }[] = [];
    const invalid: Claimed[] = [];
    for (const row of claimed) {
      if (!row.consent_granted) continue; // the claim already marked these skipped_no_consent (Principle VII)
      try {
        toSend.push({
          row,
          message: buildPushMessage({
            to: row.expo_push_token,
            title,
            subject: subjectOf(row),
          }),
        });
      } catch {
        invalid.push(row);
      }
    }
    const tickets = toSend.length > 0 ? await sender.send(toSend.map((s) => s.message)) : [];

    let sent = 0;
    await sql.begin(async (tx) => {
      for (const row of invalid) await markFailed(tx, row.outbox_id, "InvalidMessage");
      for (let i = 0; i < toSend.length; i++) {
        const { row } = toSend[i] as (typeof toSend)[number];
        const ticket = tickets[i] ?? { status: "transport_error" as const };
        if (ticket.status === "ok") {
          sent += 1;
          await tx`update app.push_outbox
                      set status = 'sent'::app.push_status, ticket_id = ${ticket.id}, sent_at = now(),
                          last_error_code = null
                    where id = ${row.outbox_id}`;
        } else if (ticket.status === "transport_error") {
          await markRetry(tx, row.outbox_id, "TransportError");
        } else if (ticket.code === "DeviceNotRegistered") {
          await markUndeliverable(tx, row.outbox_id, ticket.code, { receipt: false });
        } else if (ticket.code === "MessageRateExceeded") {
          await markRetry(tx, row.outbox_id, ticket.code);
        } else {
          // MessageTooBig, InvalidCredentials, anything else: not retryable.
          await markFailed(tx, row.outbox_id, ticket.code);
          log.error({ code: ticket.code }, "push ticket error");
        }
      }
    });
    log.info({ sent, total: toSend.length }, "push batch");
  }

  async function pass(): Promise<void> {
    for (let i = 0; i < MAX_BATCHES_PER_PASS; i++) {
      const claimed = await sql<Claimed[]>`
        select outbox_id::text as outbox_id, expo_push_token, notice_id::text as notice_id, notice_kind::text as notice_kind,
               chat_post_id::text as chat_post_id, consent_granted, urgent
          from app.dispatch_claim(${BATCH})`;
      if (claimed.length > 0) await sendBatch(claimed);
      if (claimed.length < BATCH) break;
    }
    // Terminal rows are kept 24 h (data-model §3.11, §7b.8).
    await sql`delete from app.push_outbox
               where status in ('delivered', 'failed', 'undeliverable', 'skipped_no_consent', 'skipped_chat_rule')
                 and coalesce(receipt_checked_at, sent_at, created_at) < now() - interval '24 hours'`;
  }

  async function receiptPass(): Promise<void> {
    await sql.begin(async (tx) => {
      const due = await tx<{ id: string; ticket_id: string; expired: boolean }[]>`
        select id::text as id, ticket_id, (sent_at < now() - interval '24 hours') as expired
          from app.push_outbox
         where status = 'sent' and receipt_checked_at is null and ticket_id is not null
           and sent_at < now() - ${RECEIPT_AFTER}::interval
         order by sent_at
         limit 1000
           for update skip locked`;
      if (due.length === 0) return;
      const receipts = await sender.receipts(due.map((d) => d.ticket_id));
      let delivered = 0;
      for (const row of due) {
        const receipt = receipts[row.ticket_id];
        if (receipt === undefined) {
          // Expo clears receipts after 24 h: stop waiting for one.
          if (row.expired) {
            await tx`update app.push_outbox
                        set status = 'failed'::app.push_status, last_error_code = 'ReceiptExpired',
                            receipt_checked_at = now()
                      where id = ${row.id}`;
          }
        } else if (receipt.status === "ok") {
          delivered += 1;
          await tx`update app.push_outbox
                      set status = 'delivered'::app.push_status, receipt_checked_at = now()
                    where id = ${row.id}`;
        } else if (receipt.code === "DeviceNotRegistered") {
          await markUndeliverable(tx, row.id, receipt.code, { receipt: true });
        } else {
          await tx`update app.push_outbox
                      set status = 'failed'::app.push_status, last_error_code = ${receipt.code},
                          receipt_checked_at = now()
                    where id = ${row.id}`;
          log.error({ code: receipt.code }, "push receipt error");
        }
      }
      log.info({ delivered, checked: due.length }, "push receipts");
    });
  }

  function guarded(name: string, fn: () => Promise<void>): () => void {
    return () => {
      exclusive(fn).catch((err: unknown) => {
        // The error class only: database and provider messages can hold personal data.
        log.error(
          { job: name, errorName: err instanceof Error ? err.name : "unknown" },
          "push job failed",
        );
      });
    };
  }

  const loopPass = guarded("dispatch", pass);
  const loopReceipts = guarded("receipts", receiptPass);

  return {
    runOnce: () => exclusive(pass),
    runReceiptCheck: () => exclusive(receiptPass),
    kick() {
      if (running) loopPass();
    },
    start() {
      if (running) return;
      running = true;
      timers = [setInterval(loopPass, POLL_MS), setInterval(loopReceipts, RECEIPT_EVERY_MS)];
      for (const t of timers) t.unref();
    },
    async stop() {
      running = false;
      for (const t of timers) clearInterval(t);
      timers = [];
      await chain;
    },
  };
}
