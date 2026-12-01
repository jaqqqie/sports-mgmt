import type { PushMessage } from "@sm/contracts";
import { Expo, type ExpoPushMessage } from "expo-server-sdk";
import type { PushSender, Receipt, Ticket } from "./sender.js";

const SEND_CHUNK = 100; // Expo: up to 100 messages per request
const RECEIPT_CHUNK = 1000; // Expo: up to 1000 receipt ids per request

/**
 * Sends through the Expo push service (ADR 0008) with enhanced push security (`EXPO_ACCESS_TOKEN`).
 * The SDK's default User-Agent is kept and no other header carries an identifier.
 * Requests and responses are never logged by this class; callers log ticket ids and error CODES only.
 */
export class ExpoPushSender implements PushSender {
  private readonly expo: Expo;

  constructor(opts: { accessToken?: string | undefined }) {
    this.expo = new Expo(opts.accessToken ? { accessToken: opts.accessToken } : {});
  }

  async send(messages: PushMessage[]): Promise<Ticket[]> {
    const out: Ticket[] = [];
    for (let i = 0; i < messages.length; i += SEND_CHUNK) {
      const chunk = messages.slice(i, i + SEND_CHUNK);
      try {
        const tickets = await this.expo.sendPushNotificationsAsync(chunk as ExpoPushMessage[]);
        for (let j = 0; j < chunk.length; j++) {
          const t = tickets[j];
          if (t === undefined) out.push({ status: "transport_error" });
          else if (t.status === "ok") out.push({ status: "ok", id: t.id });
          else out.push({ status: "error", code: t.details?.error ?? "Unknown" });
        }
      } catch {
        for (let j = 0; j < chunk.length; j++) out.push({ status: "transport_error" });
      }
    }
    return out;
  }

  async receipts(ids: string[]): Promise<Record<string, Receipt>> {
    const out: Record<string, Receipt> = {};
    for (let i = 0; i < ids.length; i += RECEIPT_CHUNK) {
      const result = await this.expo.getPushNotificationReceiptsAsync(
        ids.slice(i, i + RECEIPT_CHUNK),
      );
      for (const [id, r] of Object.entries(result)) {
        out[id] =
          r.status === "ok"
            ? { status: "ok" }
            : { status: "error", code: r.details?.error ?? "Unknown" };
      }
    }
    return out;
  }
}
