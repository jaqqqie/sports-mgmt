import { randomUUID } from "node:crypto";
import type { PushMessage } from "@sm/contracts";
import type { PushSender, Receipt, Ticket } from "./sender.js";

/**
 * In-memory sender for unit, integration and e2e runs (`PUSH_SENDER=fake`; refused in production).
 * The control methods match `FakePush` in test/integration/_harness.d.ts.
 */
export class FakePushSender implements PushSender {
  private sent: PushMessage[] = [];
  private issued: { ticketId: string; token: string }[] = [];
  private ticketErrors = new Map<string, { code: string }>();
  private transportFailures = 0;
  private receiptOverrides = new Map<string, Receipt>();

  get messages(): ReadonlyArray<PushMessage> {
    return this.sent;
  }

  get tickets(): ReadonlyArray<{ ticketId: string; token: string }> {
    return this.issued;
  }

  /** Forgets the sent messages and any transport failures still queued, so one test cannot leak into the next. */
  clear(): void {
    this.sent = [];
    this.transportFailures = 0;
  }

  failTicketFor(token: string, error: { code: string }): void {
    this.ticketErrors.set(token, error);
  }

  failTransport(times: number): void {
    this.transportFailures = times;
  }

  setReceipt(ticketId: string, receipt: Receipt): void {
    this.receiptOverrides.set(ticketId, receipt);
  }

  async send(messages: PushMessage[]): Promise<Ticket[]> {
    if (this.transportFailures > 0) {
      this.transportFailures -= 1;
      return messages.map(() => ({ status: "transport_error" }) as const);
    }
    return messages.map((m): Ticket => {
      this.sent.push(m);
      const failure = this.ticketErrors.get(m.to);
      if (failure) {
        this.ticketErrors.delete(m.to); // "the next ticket for token"
        return { status: "error", code: failure.code };
      }
      const id = randomUUID();
      this.issued.push({ ticketId: id, token: m.to });
      return { status: "ok", id };
    });
  }

  async receipts(ids: string[]): Promise<Record<string, Receipt>> {
    const out: Record<string, Receipt> = {};
    for (const id of ids) out[id] = this.receiptOverrides.get(id) ?? { status: "ok" };
    return out;
  }
}
